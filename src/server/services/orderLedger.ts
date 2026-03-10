import { randomUUID } from 'node:crypto'

import { sql } from 'kysely'
import type { Kysely, Transaction } from 'kysely'

import type { OneClickQuoteResponse } from '@/server/integrations/oneclick'
import type { Order } from '@/shared/domain/types'
import type { AppDatabase } from '@/server/db/appDb'

import { getAppDb } from '@/server/db/appDb'
import {
  ensureV2TokenRegistryFresh,
  getV2TokenRegistryByIds,
} from '@/server/services/tokenRegistry'
import { getCanonicalBucketComponentAssetIdMap } from '@/server/services/componentAssetCanonicalization'

export const LEDGER_SYNC_ORDER_STATUSES: Array<Order['status']> = [
  'SUCCESS',
  'FAILED',
  'REFUNDED',
  'INCOMPLETE_DEPOSIT',
]

const LEDGER_SYNC_ORDER_STATUS_SET = new Set<Order['status']>(
  LEDGER_SYNC_ORDER_STATUSES,
)

function parseIntegerBigInt(value: string | undefined): bigint | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!trimmed || !/^-?\d+$/.test(trimmed)) return null

  try {
    return BigInt(trimmed)
  } catch {
    return null
  }
}

function parseDecimalString(value: string | undefined): string | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!trimmed || !/^-?\d+(\.\d+)?$/.test(trimmed)) return null
  return trimmed
}

function parseBaseIntegerString(value: string | undefined): string | null {
  const parsed = parseIntegerBigInt(value)
  return parsed === null ? null : parsed.toString()
}

function firstNonEmpty(
  values: Array<string | undefined | null>,
): string | null {
  for (const value of values) {
    const trimmed = value?.trim()
    if (trimmed) return trimmed
  }
  return null
}

function firstIntentHash(leg: Order['swapLegs'][number]): string | null {
  return (
    leg.swapDetails?.intentHashes?.map((value) => value.trim()).find(Boolean) ??
    null
  )
}

function firstTxHash(leg: Order['swapLegs'][number]): string | null {
  return firstNonEmpty([
    ...(leg.swapDetails?.nearTxHashes ?? []),
    ...(leg.swapDetails?.originChainTxHashes?.map((tx) => tx.hash) ?? []),
    ...(leg.swapDetails?.destinationChainTxHashes?.map((tx) => tx.hash) ?? []),
  ])
}

function inferChainTypeFromTokenId(tokenId: string): 'near' | 'evm' | 'solana' {
  const normalized = tokenId.trim().toLowerCase()

  if (
    normalized.startsWith('spl:') ||
    normalized.startsWith('sol:') ||
    normalized.startsWith('1cs_v1:sol:')
  ) {
    return 'solana'
  }

  if (
    normalized.startsWith('nep141:') ||
    normalized.startsWith('near:') ||
    normalized.startsWith('1cs_v1:near:') ||
    normalized.endsWith('.near')
  ) {
    return 'near'
  }

  return 'evm'
}

const STABLECOIN_FALLBACK_DECIMALS = 6
const STABLECOIN_ADDRESS_MARKERS: Record<'USDC' | 'USDT', Array<string>> = {
  USDC: [
    // Ethereum USDC
    '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    // Base USDC
    '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
  ],
  USDT: [
    // Ethereum USDT
    '0xdac17f958d2ee523a2206206994597c13d831ec7',
  ],
}

function inferStablecoinSymbolFromTokenId(
  tokenId: string,
): 'USDC' | 'USDT' | null {
  const normalized = tokenId.trim().toLowerCase()
  if (!normalized) return null

  const parts = new Set(normalized.split(/[^a-z0-9]+/).filter(Boolean))
  if (parts.has('usdc')) return 'USDC'
  if (parts.has('usdt')) return 'USDT'

  for (const [symbol, addresses] of Object.entries(
    STABLECOIN_ADDRESS_MARKERS,
  )) {
    if (addresses.some((address) => normalized.includes(address))) {
      return symbol as 'USDC' | 'USDT'
    }
  }

  return null
}

function inferFallbackTokenMetadata(tokenId: string): {
  symbol: string
  name: string
  decimals: number
} {
  const stablecoinSymbol = inferStablecoinSymbolFromTokenId(tokenId)
  if (stablecoinSymbol) {
    return {
      symbol: stablecoinSymbol,
      name: stablecoinSymbol,
      decimals: STABLECOIN_FALLBACK_DECIMALS,
    }
  }

  return {
    symbol: tokenId,
    name: tokenId,
    decimals: 0,
  }
}

function detailsChanged(
  a: Order['swapLegs'][number]['swapDetails'],
  b: Order['swapLegs'][number]['swapDetails'],
): boolean {
  return JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)
}

async function getOrderLegIdByIndex(
  orderId: string,
  executor?: Kysely<AppDatabase> | Transaction<AppDatabase>,
): Promise<Map<number, string>> {
  const db = executor ?? getAppDb()
  const rows = await db
    .selectFrom('bucket_order_legs')
    .select(['id', 'leg_index'])
    .where('order_id', '=', orderId)
    .execute()

  return new Map(rows.map((row) => [row.leg_index, row.id]))
}

async function ensureLedgerTokensExist(tokenIds: Array<string>): Promise<void> {
  const unique = Array.from(
    new Set(tokenIds.map((tokenId) => tokenId.trim()).filter(Boolean)),
  )
  if (unique.length === 0) return

  try {
    await ensureV2TokenRegistryFresh()
  } catch {
    // Continue with placeholder upserts.
  }

  const existingById = await getV2TokenRegistryByIds(unique)
  const missing = unique.filter((tokenId) => !existingById.has(tokenId))
  if (missing.length === 0) return

  const nowIso = new Date().toISOString()
  const db = getAppDb()

  await db
    .insertInto('v2_tokens')
    .values(
      missing.map((tokenId) => {
        const fallback = inferFallbackTokenMetadata(tokenId)
        return {
          token_id: tokenId,
          chain_type: inferChainTypeFromTokenId(tokenId),
          contract_address: null,
          decimals: fallback.decimals,
          symbol: fallback.symbol,
          name: fallback.name,
          icon_url: null,
          coingecko_id: null,
          source: 'manual' as const,
          updated_at: nowIso,
        }
      }),
    )
    .onConflict((oc) => oc.column('token_id').doNothing())
    .execute()
}

export async function appendOrderLegQuotes(args: {
  orderId: string
  quoteRequests: Array<Record<string, unknown>>
  quoteResponses: Array<OneClickQuoteResponse>
  isDryRun: boolean
  quotedAt?: Date
  executor?: Kysely<AppDatabase> | Transaction<AppDatabase>
}): Promise<number> {
  if (args.quoteResponses.length === 0) return 0

  const legIdByIndex = await getOrderLegIdByIndex(args.orderId, args.executor)
  const quotedAt = (args.quotedAt ?? new Date()).toISOString()

  const values: Array<{
    id: string
    bucket_order_leg_id: string
    quoted_at: string
    is_dry_run: boolean
    amount_in_usd: string | null
    amount_out_est_base: string | null
    amount_out_min_base: string | null
    request_json: Record<string, unknown>
    response_json: OneClickQuoteResponse
  }> = []

  for (const [idx, response] of args.quoteResponses.entries()) {
    const legId = legIdByIndex.get(idx)
    if (!legId) continue

    values.push({
      id: randomUUID(),
      bucket_order_leg_id: legId,
      quoted_at: quotedAt,
      is_dry_run: args.isDryRun,
      amount_in_usd: parseDecimalString(response.quote.amountInUsd),
      amount_out_est_base: parseBaseIntegerString(response.quote.amountOut),
      amount_out_min_base: parseBaseIntegerString(response.quote.minAmountOut),
      request_json: args.quoteRequests[idx] ?? {},
      response_json: response,
    })
  }

  if (values.length === 0) return 0

  const db = args.executor ?? getAppDb()
  await db.insertInto('v2_order_leg_quotes').values(values).execute()
  return values.length
}

export async function appendOrderLegStatusEvents(args: {
  orderId: string
  previousOrder: Order
  nextOrder: Order
  observedAt?: Date
}): Promise<number> {
  const legIdByIndex = await getOrderLegIdByIndex(args.orderId)

  const rows: Array<{
    id: string
    bucket_order_leg_id: string
    observed_at: string
    status: string
    amount_in_base: string | null
    amount_out_base: string | null
    intent_hash: string | null
    tx_hash: string | null
    swap_details: unknown | null
  }> = []

  for (const [idx, nextLeg] of args.nextOrder.swapLegs.entries()) {
    const legId = legIdByIndex.get(idx)
    if (!legId) continue

    const prevLeg = args.previousOrder.swapLegs[idx]
    const didChange =
      prevLeg.status !== nextLeg.status ||
      detailsChanged(prevLeg.swapDetails, nextLeg.swapDetails)
    if (!didChange) continue

    const txHash = firstTxHash(nextLeg) ?? firstTxHash(prevLeg) ?? null
    const observedAt =
      nextLeg.updatedAt?.toISOString() ??
      args.observedAt?.toISOString() ??
      args.nextOrder.updatedAt.toISOString()

    rows.push({
      id: randomUUID(),
      bucket_order_leg_id: legId,
      observed_at: observedAt,
      status: nextLeg.status,
      amount_in_base: parseBaseIntegerString(
        nextLeg.swapDetails?.amountIn ?? nextLeg.amountIn,
      ),
      amount_out_base: parseBaseIntegerString(nextLeg.swapDetails?.amountOut),
      intent_hash: firstIntentHash(nextLeg),
      tx_hash: txHash,
      swap_details: nextLeg.swapDetails ?? null,
    })
  }

  if (rows.length === 0) return 0

  const db = getAppDb()
  await db.insertInto('v2_order_leg_status_events').values(rows).execute()
  return rows.length
}

export async function syncOrderLedgerFromOrder(args: {
  order: Order
}): Promise<number> {
  const order = args.order
  if (!LEDGER_SYNC_ORDER_STATUS_SET.has(order.status)) return 0

  const rawTokenIds: Array<string> = []
  for (const leg of order.swapLegs) {
    if (leg.status !== 'SUCCESS') continue
    rawTokenIds.push(leg.fundingTokenId ?? order.quote.fundingTokenId)
    rawTokenIds.push(leg.destinationAssetId)
  }
  const canonicalTokenIdByRaw =
    await getCanonicalBucketComponentAssetIdMap(rawTokenIds)
  const canonicalizeTokenId = (tokenId: string): string => {
    const trimmed = tokenId.trim()
    if (!trimmed) return ''
    return canonicalTokenIdByRaw.get(trimmed) ?? trimmed
  }

  const tokenIds = new Set<string>()
  for (const leg of order.swapLegs) {
    if (leg.status !== 'SUCCESS') continue

    const fundingTokenId = canonicalizeTokenId(
      leg.fundingTokenId ?? order.quote.fundingTokenId,
    )
    const destinationTokenId = canonicalizeTokenId(leg.destinationAssetId)

    if (fundingTokenId) tokenIds.add(fundingTokenId)
    if (destinationTokenId) tokenIds.add(destinationTokenId)
  }

  await ensureLedgerTokensExist(Array.from(tokenIds))

  const db = getAppDb()
  const orderBlockHeight = order.openBlockHeight ?? null
  const orderBlockTimestamp = order.openBlockTimestamp?.toISOString() ?? null

  let syncedTransactions = 0

  for (const [legIndex, leg] of order.swapLegs.entries()) {
    if (leg.status !== 'SUCCESS') continue

    const fundingTokenId = canonicalizeTokenId(
      leg.fundingTokenId ?? order.quote.fundingTokenId,
    )
    const destinationTokenId = canonicalizeTokenId(leg.destinationAssetId)
    if (!fundingTokenId || !destinationTokenId) continue

    const amountInBase = parseIntegerBigInt(
      leg.swapDetails?.amountIn ?? leg.amountIn,
    )
    const amountOutBase = parseIntegerBigInt(
      leg.swapDetails?.amountOut ??
        order.quote.legs[legIndex]?.estimatedOutAmount,
    )

    const deltaByToken = new Map<string, bigint>()

    if (amountInBase !== null && amountInBase !== 0n) {
      const debit = amountInBase < 0n ? amountInBase : -amountInBase
      deltaByToken.set(
        fundingTokenId,
        (deltaByToken.get(fundingTokenId) ?? 0n) + debit,
      )
    }

    if (amountOutBase !== null && amountOutBase !== 0n) {
      const credit = amountOutBase < 0n ? -amountOutBase : amountOutBase
      deltaByToken.set(
        destinationTokenId,
        (deltaByToken.get(destinationTokenId) ?? 0n) + credit,
      )
    }

    if (deltaByToken.size === 0) continue

    const occurredAt = leg.updatedAt ?? order.openSettledAt ?? order.updatedAt

    const sourceRef = `order:${order.id}:leg:${legIndex}`
    const txIntentHash = firstIntentHash(leg)
    const txHash = firstTxHash(leg)

    await db.transaction().execute(async (trx) => {
      const tx = await trx
        .insertInto('v2_ledger_transactions')
        .values({
          id: randomUUID(),
          user_id: order.intentsAccountId,
          occurred_at: occurredAt.toISOString(),
          source: 'order',
          source_ref: sourceRef,
          order_id: order.id,
          intent_hash: txIntentHash,
          tx_hash: txHash,
          block_height: orderBlockHeight,
          block_timestamp: orderBlockTimestamp,
          is_provisional: false,
          metadata: {
            order_kind: order.quote.kind,
            leg_index: legIndex,
            funding_token_id: fundingTokenId,
            destination_token_id: destinationTokenId,
          },
        })
        .onConflict((oc) =>
          oc.columns(['user_id', 'source', 'source_ref']).doUpdateSet({
            occurred_at: occurredAt.toISOString(),
            order_id: order.id,
            intent_hash: txIntentHash,
            tx_hash: txHash,
            block_height: orderBlockHeight,
            block_timestamp: orderBlockTimestamp,
            is_provisional: false,
            metadata: {
              order_kind: order.quote.kind,
              leg_index: legIndex,
              funding_token_id: fundingTokenId,
              destination_token_id: destinationTokenId,
            },
          }),
        )
        .returning('id')
        .executeTakeFirst()

      const ledgerTransactionId = tx?.id
      if (!ledgerTransactionId) return

      const entryValues = Array.from(deltaByToken.entries()).map(
        ([tokenId, delta]) => ({
          id: randomUUID(),
          ledger_transaction_id: ledgerTransactionId,
          token_id: tokenId,
          delta_base: delta.toString(),
          delta_usd: null,
          created_at: occurredAt.toISOString(),
        }),
      )

      // Reconcile rows for this leg transaction so stale token entries from
      // prior replays (for example after token-id canonicalization changes) are
      // removed instead of accumulating.
      await trx
        .deleteFrom('v2_ledger_entries')
        .where('ledger_transaction_id', '=', ledgerTransactionId)
        .where(
          'token_id',
          'not in',
          entryValues.map((entry) => entry.token_id),
        )
        .execute()

      await trx
        .insertInto('v2_ledger_entries')
        .values(entryValues)
        .onConflict((oc) =>
          oc.columns(['ledger_transaction_id', 'token_id']).doUpdateSet({
            delta_base: sql`excluded.delta_base`,
            delta_usd: sql`excluded.delta_usd`,
          }),
        )
        .execute()
    })

    syncedTransactions += 1
  }

  return syncedTransactions
}
