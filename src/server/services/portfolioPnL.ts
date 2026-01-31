import { daysWindowSince, summarizePerformanceFromSeries } from './feed'

import type {
  Basket,
  BasketPnLRow,
  BenchmarkPoint,
  Order,
} from '@/shared/domain/types'

type IntentsBalancesResult = {
  balances: Record<string, string>
  errors?: Array<{ tokenId: string; message: string }>
}

function parseUsd(raw: string | undefined): number {
  if (!raw) return 0
  const n = Number(raw)
  if (!Number.isFinite(n)) return 0
  return n
}

function formatUsd(amount: number): string {
  if (!Number.isFinite(amount)) return '0.00'
  return amount.toFixed(2)
}

function formatPct(pct: number): string {
  if (!Number.isFinite(pct)) return '0.00'
  return pct.toFixed(2)
}

function parseBaseUnits(raw: string | undefined): bigint {
  if (!raw) return 0n
  try {
    return BigInt(raw)
  } catch {
    return 0n
  }
}

export async function computeBasketPnLRows(args: {
  intentsAccountId: string
  orders: Array<Order>
  basketNameById: Map<string, string>
  getBasketSeries: (args: {
    basket: Basket
    days: number
  }) => Promise<Array<BenchmarkPoint>>
  getIntentsBalances: (args: {
    intentsAccountId: string
    tokenIds: Array<string>
  }) => Promise<IntentsBalancesResult>
  nowMs?: number
}): Promise<Array<BasketPnLRow>> {
  const nowMs = args.nowMs ?? Date.now()

  const successOrders = args.orders.filter(
    (o) =>
      o.intentsAccountId === args.intentsAccountId && o.status === 'SUCCESS',
  )
  if (successOrders.length === 0) return []

  const ordersByBasketId = new Map<string, Array<Order>>()
  for (const order of successOrders) {
    const existing = ordersByBasketId.get(order.basketId) ?? []
    existing.push(order)
    ordersByBasketId.set(order.basketId, existing)
  }

  const rows: Array<BasketPnLRow> = []

  for (const [basketId, orders] of ordersByBasketId.entries()) {
    const sortedOrders = orders
      .slice()
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    const first = sortedOrders.at(0)
    const last = sortedOrders.at(-1)
    if (!first || !last) continue

    const basketName = args.basketNameById.get(basketId) ?? basketId

    const snapshotBasket: Basket = {
      id: basketId,
      name: basketName,
      description: 'User basket',
      riskTag: 'custom',
      benchmarkIds: ['bitcoin', 'sp500'],
      components: first.quote.legs.map((l) => ({
        assetId: l.assetId,
        weightBps: l.weightBps,
      })),
    }

    let basketSeries: Array<BenchmarkPoint> = []
    try {
      basketSeries = await args.getBasketSeries({
        basket: snapshotBasket,
        days: daysWindowSince(first.createdAt, nowMs),
      })
    } catch {
      basketSeries = []
    }

    let investedUsd = 0
    let valueUsd = 0

    for (const order of sortedOrders) {
      const orderInvestedUsd = order.quote.legs.reduce(
        (sum, leg) => sum + parseUsd(leg.spendAmountUsd),
        0,
      )

      investedUsd += orderInvestedUsd

      const perf = basketSeries.length
        ? summarizePerformanceFromSeries({
            series: basketSeries,
            startAt: order.createdAt,
          })
        : null

      const returnPct = perf?.returnPct ?? 0
      valueUsd += orderInvestedUsd * (1 + returnPct)
    }

    const pnlUsd = valueUsd - investedUsd
    const pnlPct = investedUsd > 0 ? (pnlUsd / investedUsd) * 100 : 0

    const expectedByTokenId = new Map<string, bigint>()
    for (const order of sortedOrders) {
      for (const leg of order.quote.legs) {
        const tokenId = leg.assetId
        const prev = expectedByTokenId.get(tokenId) ?? 0n
        expectedByTokenId.set(
          tokenId,
          prev + parseBaseUnits(leg.estimatedOutAmount),
        )
      }
    }

    const tokenIds = Array.from(expectedByTokenId.keys())

    let balances: Record<string, string> = {}
    const errorTokenIds = new Set<string>()
    try {
      const res = await args.getIntentsBalances({
        intentsAccountId: args.intentsAccountId,
        tokenIds,
      })
      balances = res.balances
      for (const e of res.errors ?? []) errorTokenIds.add(e.tokenId)
    } catch {
      for (const tokenId of tokenIds) errorTokenIds.add(tokenId)
    }

    const changedTokenIds: Array<string> = []
    for (const tokenId of tokenIds) {
      const expected = expectedByTokenId.get(tokenId) ?? 0n
      const actual = parseBaseUnits(balances[tokenId])
      if (errorTokenIds.has(tokenId) || actual !== expected) {
        changedTokenIds.push(tokenId)
      }
    }

    rows.push({
      basketId,
      basketName,
      orderCount: sortedOrders.length,
      firstBuyAt: first.createdAt,
      lastBuyAt: last.createdAt,
      investedUsd: formatUsd(investedUsd),
      valueUsd: formatUsd(valueUsd),
      pnlUsd: formatUsd(pnlUsd),
      pnlPct: formatPct(pnlPct),
      balanceChanged: changedTokenIds.length > 0,
      balanceChangedTokenIds: changedTokenIds.slice(0, 10),
    })
  }

  rows.sort((a, b) => b.lastBuyAt.getTime() - a.lastBuyAt.getTime())
  return rows
}
