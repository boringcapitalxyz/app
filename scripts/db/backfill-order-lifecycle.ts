import { destroyAppDbForTests } from '../../src/server/db/appDb'
import { resolveOrderLifecyclePoint } from '../../src/server/services/orderLifecycleMetadata'
import {
  getMockOrder,
  listMockOrders,
  upsertMockOrder,
} from '../../src/server/store/orders'
import { loadDotenv } from './env'
import type { Order } from '../../src/shared/domain/types'

function parseNumberArg(name: string, fallback: number): number {
  const arg = process.argv.find((value) => value.startsWith(`--${name}=`))
  if (!arg) return fallback
  const raw = arg.split('=')[1]
  const parsed = Number(raw)
  if (!Number.isFinite(parsed)) return fallback
  return Math.max(1, Math.trunc(parsed))
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`)
}

function sameDate(a: Date | undefined, b: Date | undefined): boolean {
  if (!a && !b) return true
  if (!a || !b) return false
  return a.getTime() === b.getTime()
}

function buildOpenPatch(
  order: Order,
  lifecycle: Awaited<ReturnType<typeof resolveOrderLifecyclePoint>>,
): { next: Order; changed: boolean } {
  const next: Order = { ...order }
  let changed = false

  if (
    lifecycle.settledAt &&
    !sameDate(order.openSettledAt, lifecycle.settledAt)
  ) {
    next.openSettledAt = lifecycle.settledAt
    changed = true
  }
  if (lifecycle.intentHash && lifecycle.intentHash !== order.openIntentHash) {
    next.openIntentHash = lifecycle.intentHash
    changed = true
  }
  if (lifecycle.txHash && lifecycle.txHash !== order.openTxHash) {
    next.openTxHash = lifecycle.txHash
    changed = true
  }
  if (
    lifecycle.blockHeight &&
    lifecycle.blockHeight !== order.openBlockHeight
  ) {
    next.openBlockHeight = lifecycle.blockHeight
    changed = true
  }
  if (
    lifecycle.blockTimestamp &&
    !sameDate(order.openBlockTimestamp, lifecycle.blockTimestamp)
  ) {
    next.openBlockTimestamp = lifecycle.blockTimestamp
    changed = true
  }

  return { next, changed }
}

function applyClosePatch(args: {
  order: Order
  lifecycle: Awaited<ReturnType<typeof resolveOrderLifecyclePoint>>
}): { next: Order; changed: boolean } {
  const { order, lifecycle } = args
  const next: Order = { ...order }
  let changed = false

  if (
    lifecycle.settledAt &&
    !sameDate(order.closeSettledAt, lifecycle.settledAt)
  ) {
    next.closeSettledAt = lifecycle.settledAt
    changed = true
  }
  if (lifecycle.intentHash && lifecycle.intentHash !== order.closeIntentHash) {
    next.closeIntentHash = lifecycle.intentHash
    changed = true
  }
  if (lifecycle.txHash && lifecycle.txHash !== order.closeTxHash) {
    next.closeTxHash = lifecycle.txHash
    changed = true
  }
  if (
    lifecycle.blockHeight &&
    lifecycle.blockHeight !== order.closeBlockHeight
  ) {
    next.closeBlockHeight = lifecycle.blockHeight
    changed = true
  }
  if (
    lifecycle.blockTimestamp &&
    !sameDate(order.closeBlockTimestamp, lifecycle.blockTimestamp)
  ) {
    next.closeBlockTimestamp = lifecycle.blockTimestamp
    changed = true
  }

  return { next, changed }
}

loadDotenv()

const limit = parseNumberArg('limit', 10_000)
const dryRun = hasFlag('dry-run')

console.log(
  `Backfilling lifecycle metadata (limit=${limit}, mode=${
    dryRun ? 'dry-run' : 'write'
  })...`,
)

const successOrders = await listMockOrders({
  statuses: ['SUCCESS'],
  limit,
})

const closeLifecycleByInvestmentId = new Map<
  string,
  Awaited<ReturnType<typeof resolveOrderLifecyclePoint>>
>()

let scanned = 0
let openUpdated = 0
let closeUpdated = 0

for (const order of successOrders) {
  scanned += 1

  const lifecycle = await resolveOrderLifecyclePoint({ order })
  const openPatch = buildOpenPatch(order, lifecycle)

  if (openPatch.changed) {
    openUpdated += 1
    if (!dryRun) {
      await upsertMockOrder({
        ...openPatch.next,
        updatedAt: new Date(),
      })
    }
  }

  if (
    order.quote.kind === 'EXIT' &&
    order.quote.exitForOrderId &&
    !closeLifecycleByInvestmentId.has(order.quote.exitForOrderId)
  ) {
    closeLifecycleByInvestmentId.set(order.quote.exitForOrderId, lifecycle)
  }
}

for (const [investmentOrderId, lifecycle] of closeLifecycleByInvestmentId) {
  const investmentOrder = await getMockOrder(investmentOrderId)
  if (!investmentOrder) continue

  const closePatch = applyClosePatch({ order: investmentOrder, lifecycle })
  if (!closePatch.changed) continue

  closeUpdated += 1
  if (!dryRun) {
    await upsertMockOrder({
      ...closePatch.next,
      updatedAt: new Date(),
    })
  }
}

console.log(`Scanned: ${scanned}`)
console.log(`Open lifecycle updated: ${openUpdated}`)
console.log(`Close lifecycle updated: ${closeUpdated}`)
console.log(
  `EXIT->INVEST links processed: ${closeLifecycleByInvestmentId.size}`,
)

if (successOrders.length >= limit) {
  console.log(
    'Reached the configured limit. Re-run with a larger --limit to continue backfill.',
  )
}

await destroyAppDbForTests()
