import { syncOrderLedgerFromOrder } from '@/server/services/orderLedger'
import { listMockOrders } from '@/server/store/orders'

export type PortfolioLedgerSyncResult = {
  fetched: number
  inserted: number
  cursor: { lastBlockTimestamp: string | null; lastEventId: string | null }
}

export async function syncPortfolioLedger(args: {
  intentsAccountId: string
  maxRows?: number
}): Promise<PortfolioLedgerSyncResult> {
  const limit = Math.max(1, Math.min(args.maxRows ?? 10_000, 50_000))

  const successfulOrders = await listMockOrders({
    accountId: args.intentsAccountId,
    statuses: ['SUCCESS'],
    limit,
  })

  const ordered = successfulOrders
    .slice()
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())

  let inserted = 0
  for (const order of ordered) {
    inserted += await syncOrderLedgerFromOrder({ order })
  }

  let lastBlockTimestamp: string | null = null
  if (ordered.length > 0) {
    const lastOrder = ordered[ordered.length - 1]
    lastBlockTimestamp = lastOrder.openBlockTimestamp
      ? lastOrder.openBlockTimestamp.toISOString()
      : lastOrder.openSettledAt
        ? lastOrder.openSettledAt.toISOString()
        : lastOrder.updatedAt.toISOString()
  }

  return {
    fetched: ordered.length,
    inserted,
    cursor: {
      lastBlockTimestamp,
      lastEventId: null,
    },
  }
}
