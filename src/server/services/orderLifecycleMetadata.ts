import type {
  Order,
  OrderSwapDetails,
  OrderTxHash,
} from '@/shared/domain/types'
import { fastNearMainnetRpc } from '@/server/integrations/fastnear'

type LifecyclePoint = {
  settledAt?: Date
  intentHash?: string
  txHash?: string
  blockHeight?: number
  blockTimestamp?: Date
}

function nonEmpty(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function pickFirstTxHash(
  entries: Array<OrderTxHash> | undefined,
): string | undefined {
  if (!entries?.length) return undefined
  for (const entry of entries) {
    const hash = nonEmpty(entry.hash)
    if (hash) return hash
  }
  return undefined
}

function pickFirstDetailsHash(details: OrderSwapDetails | undefined): {
  intentHash?: string
  nearTxHash?: string
  originTxHash?: string
  destinationTxHash?: string
} {
  if (!details) return {}
  return {
    intentHash: details.intentHashes?.find(Boolean),
    nearTxHash: details.nearTxHashes?.find(Boolean),
    originTxHash: pickFirstTxHash(details.originChainTxHashes),
    destinationTxHash: pickFirstTxHash(details.destinationChainTxHashes),
  }
}

function isLikelyNearTxHash(hash: string): boolean {
  const trimmed = hash.trim()
  if (!trimmed) return false
  if (trimmed.startsWith('0x')) return false
  if (trimmed.length < 32 || trimmed.length > 70) return false
  // NEAR tx hashes are base58-like; reject placeholder ids and non-NEAR formats.
  return /^[1-9A-HJ-NP-Za-km-z]+$/.test(trimmed)
}

function toRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function getNestedString(
  value: unknown,
  path: Array<string>,
): string | undefined {
  let curr: unknown = value
  for (const key of path) {
    const rec = toRecord(curr)
    if (!rec) return undefined
    curr = rec[key]
  }
  return nonEmpty(curr)
}

function getNestedInt(value: unknown, path: Array<string>): number | undefined {
  let curr: unknown = value
  for (const key of path) {
    const rec = toRecord(curr)
    if (!rec) return undefined
    curr = rec[key]
  }

  if (typeof curr === 'number' && Number.isFinite(curr)) return Math.trunc(curr)
  if (typeof curr === 'string') {
    const num = Number(curr.trim())
    if (Number.isFinite(num)) return Math.trunc(num)
  }
  return undefined
}

function parseNearTimestampMs(blockHeader: unknown): number | undefined {
  const nanosRaw =
    getNestedString(blockHeader, ['timestamp_nanosec']) ??
    getNestedString(blockHeader, ['timestamp'])

  if (nanosRaw) {
    try {
      const ns = BigInt(nanosRaw)
      return Number(ns / 1_000_000n)
    } catch {
      return undefined
    }
  }

  const nanosNum =
    getNestedInt(blockHeader, ['timestamp_nanosec']) ??
    getNestedInt(blockHeader, ['timestamp'])
  if (typeof nanosNum !== 'number') return undefined
  return Math.trunc(nanosNum / 1_000_000)
}

function buildSignerHints(order: Order): Array<string> {
  const hints = new Set<string>()
  if (order.intentsAccountId) hints.add(order.intentsAccountId)
  hints.add('intents.near')
  for (const leg of order.swapLegs) {
    if (leg.depositAddress.endsWith('.near')) hints.add(leg.depositAddress)
  }
  return Array.from(hints)
}

export async function resolveNearTxBlockMetadata(args: {
  order: Order
  txHash: string
}): Promise<Pick<LifecyclePoint, 'blockHeight' | 'blockTimestamp'>> {
  const txHash = nonEmpty(args.txHash)
  if (!txHash || !isLikelyNearTxHash(txHash)) return {}

  const signerHints = buildSignerHints(args.order)
  if (signerHints.length === 0) return {}

  for (const signerId of signerHints) {
    try {
      const txRes = await fastNearMainnetRpc('tx', [txHash, signerId])
      const blockHash = getNestedString(txRes, [
        'transaction_outcome',
        'block_hash',
      ])
      if (!blockHash) continue

      const blockRes = await fastNearMainnetRpc('block', {
        block_id: blockHash,
      })
      const blockHeight = getNestedInt(blockRes, ['header', 'height'])
      const timestampMs = parseNearTimestampMs(
        getNestedObject(blockRes, ['header']),
      )

      const blockTimestamp =
        typeof timestampMs === 'number' && Number.isFinite(timestampMs)
          ? new Date(timestampMs)
          : undefined

      if (blockHeight || blockTimestamp) {
        return { blockHeight, blockTimestamp }
      }
    } catch {
      // Best-effort: a tx hash may not belong to this signer hint or chain.
      continue
    }
  }

  return {}
}

function getNestedObject(
  value: unknown,
  path: Array<string>,
): Record<string, unknown> | null {
  let curr: unknown = value
  for (const key of path) {
    const rec = toRecord(curr)
    if (!rec) return null
    curr = rec[key]
  }
  return toRecord(curr)
}

export async function resolveOrderLifecyclePoint(args: {
  order: Order
  swapLegs?: Order['swapLegs']
}): Promise<LifecyclePoint> {
  const legs = args.swapLegs ?? args.order.swapLegs

  const settledAt = (() => {
    const updatedAtValues = legs
      .map((leg) => leg.updatedAt)
      .filter((d): d is Date => d instanceof Date)
      .map((d) => d.getTime())
    if (updatedAtValues.length === 0) return undefined
    return new Date(Math.max(...updatedAtValues))
  })()

  let intentHash: string | undefined
  let nearTxHash: string | undefined
  let originTxHash: string | undefined
  let destinationTxHash: string | undefined

  for (const leg of legs) {
    const detailsHashes = pickFirstDetailsHash(leg.swapDetails)
    if (!intentHash) intentHash = detailsHashes.intentHash
    if (!nearTxHash) nearTxHash = detailsHashes.nearTxHash
    if (!originTxHash) originTxHash = detailsHashes.originTxHash
    if (!destinationTxHash) destinationTxHash = detailsHashes.destinationTxHash
  }

  const txHash =
    nearTxHash ?? originTxHash ?? destinationTxHash ?? args.order.depositTxHash

  const nearTxCandidate =
    nearTxHash ?? (txHash && isLikelyNearTxHash(txHash) ? txHash : undefined)
  const nearBlockMeta =
    nearTxCandidate === undefined
      ? {}
      : await resolveNearTxBlockMetadata({
          order: args.order,
          txHash: nearTxCandidate,
        })

  return {
    settledAt,
    intentHash,
    txHash,
    blockHeight: nearBlockMeta.blockHeight,
    blockTimestamp: nearBlockMeta.blockTimestamp,
  }
}
