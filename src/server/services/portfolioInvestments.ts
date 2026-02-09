import type { Order } from '@/shared/domain/types'

export function filterActiveInvestmentOrdersFromSuccessOrders(
  successOrders: Array<Order>,
): Array<Order> {
  const investmentOrders = successOrders.filter(
    (o) => o.quote.kind === 'INVEST',
  )

  const exitOrders = successOrders.filter((o) => o.quote.kind === 'EXIT')
  if (exitOrders.length === 0) return investmentOrders

  const exitedInvestmentIds = new Set<string>()
  for (const o of exitOrders) {
    // Schema enforces this for EXIT quotes; keep a defensive guard to avoid
    // breaking the portfolio page if the DB contains unexpected legacy rows.
    if (o.quote.exitForOrderId) exitedInvestmentIds.add(o.quote.exitForOrderId)
  }

  return investmentOrders.filter((o) => !exitedInvestmentIds.has(o.id))
}
