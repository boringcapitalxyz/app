import type { Order, QuotePreview } from '@/shared/domain/types'

const orders = new Map<string, Order>()

export function createMockOrder(args: {
  basketId: string
  quote: QuotePreview
  intentsAccountId?: string
}) {
  const now = new Date()
  const id = crypto.randomUUID()

  const order: Order = {
    id,
    basketId: args.basketId,
    createdAt: now,
    updatedAt: now,
    status: 'PENDING_DEPOSIT',
    quote: args.quote,
    intentsAccountId: args.intentsAccountId ?? 'demo.near',
    swapLegs: args.quote.legs.map((leg, idx) => ({
      destinationAssetId: leg.assetId,
      depositAddress: `intents:deposit:${id}:${idx}`,
      depositMemo: `basket:${args.basketId}`,
      amountIn: leg.spendAmount,
      amountInFormatted: leg.spendAmount,
      minAmountOut: '0',
      amountOutFormatted: '0',
      status: 'PENDING_DEPOSIT',
    })),
  }

  orders.set(order.id, order)
  return order
}

export function getMockOrder(orderId: string) {
  return orders.get(orderId)
}

export function upsertMockOrder(order: Order) {
  orders.set(order.id, order)
  return order
}

export function submitMockDepositTx(args: { orderId: string; txHash: string }) {
  const existing = orders.get(args.orderId)
  if (!existing) return undefined

  const now = new Date()
  const next: Order = {
    ...existing,
    depositTxHash: args.txHash,
    depositSubmittedAt: now,
    status: 'PROCESSING',
    swapLegs: existing.swapLegs.map((leg) => ({
      ...leg,
      status: 'PROCESSING',
    })),
    updatedAt: now,
  }

  orders.set(next.id, next)
  return next
}

export function pollMockOrderStatus(orderId: string) {
  const existing = orders.get(orderId)
  if (!existing) return undefined

  const now = new Date()
  const ageMs = now.getTime() - existing.createdAt.getTime()

  let status = existing.status
  if (status === 'PENDING_DEPOSIT' && ageMs > 60_000) {
    status = 'INCOMPLETE_DEPOSIT'
  }

  if (status === 'PROCESSING') {
    const start = existing.depositSubmittedAt ?? existing.updatedAt
    const processingMs = now.getTime() - start.getTime()
    if (processingMs > 15_000) {
      status = 'SUCCESS'
    }
  }

  if (status === existing.status) {
    return existing
  }

  const next: Order = {
    ...existing,
    status,
    swapLegs: existing.swapLegs.map((leg) => ({ ...leg, status })),
    updatedAt: now,
  }
  orders.set(next.id, next)
  return next
}
