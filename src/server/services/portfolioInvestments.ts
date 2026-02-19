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
    exitedInvestmentIds.add(o.investmentId)
  }

  return investmentOrders.filter(
    (o) => !exitedInvestmentIds.has(o.investmentId),
  )
}
