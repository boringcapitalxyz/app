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

type IndexedQuote = {
  destinationAssetId: string
  timestamp: Date
  amountInUsd: number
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

function parseUsdNumber(raw: number | undefined): number {
  if (typeof raw !== 'number') return 0
  if (!Number.isFinite(raw)) return 0
  return raw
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
      description: 'User bucket',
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

export async function computeBasketPnLRowsFromIndexedQuotes(args: {
  baskets: Array<Basket>
  quotes: Array<IndexedQuote>
  getBasketSeries: (args: {
    basket: Basket
    days: number
  }) => Promise<Array<BenchmarkPoint>>
  nowMs?: number
}): Promise<Array<BasketPnLRow>> {
  const nowMs = args.nowMs ?? Date.now()
  const quotes = args.quotes
    .filter(
      (q) =>
        Boolean(q.destinationAssetId) &&
        Number.isFinite(q.timestamp.getTime()) &&
        Number.isFinite(q.amountInUsd),
    )
    .slice()
    .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime())

  if (quotes.length === 0) return []

  const basketsByExactKey = new Map<string, Basket>()

  for (const basket of args.baskets) {
    const tokenIds = basket.components.map((c) => c.assetId).filter(Boolean)
    const key = tokenIds.slice().sort().join('|')
    if (key) basketsByExactKey.set(key, basket)
  }

  const quotesBySecond = new Map<number, Array<IndexedQuote>>()
  for (const quote of quotes) {
    const sec = Math.floor(quote.timestamp.getTime() / 1000)
    const list = quotesBySecond.get(sec) ?? []
    list.push(quote)
    quotesBySecond.set(sec, list)
  }

  const eventsByBasketId = new Map<
    string,
    Array<{ at: Date; investedUsd: number }>
  >()

  for (const [sec, groupQuotes] of quotesBySecond.entries()) {
    const at = new Date(sec * 1000)

    const groupAssets = Array.from(
      new Set(groupQuotes.map((q) => q.destinationAssetId).filter(Boolean)),
    )
    if (groupAssets.length === 0) continue
    groupAssets.sort()

    const exactKey = groupAssets.join('|')
    let basket = basketsByExactKey.get(exactKey)

    if (!basket) {
      let best: Basket | null = null
      for (const candidate of args.baskets) {
        const candidateIds = candidate.components
          .map((c) => c.assetId)
          .filter(Boolean)
        if (candidateIds.length === 0) continue

        const isSubset = candidateIds.every((id) => groupAssets.includes(id))
        if (!isSubset) continue

        if (!best || candidateIds.length > best.components.length) {
          best = candidate
        } else if (candidateIds.length === best.components.length) {
          best = null
        }
      }
      basket = best ?? undefined
    }

    if (!basket) continue

    const basketTokenIds = new Set(
      basket.components.map((c) => c.assetId).filter(Boolean),
    )
    const investedUsd = groupQuotes.reduce(
      (sum, q) =>
        basketTokenIds.has(q.destinationAssetId)
          ? sum + parseUsdNumber(q.amountInUsd)
          : sum,
      0,
    )
    if (investedUsd <= 0) continue

    const events = eventsByBasketId.get(basket.id) ?? []
    events.push({ at, investedUsd })
    eventsByBasketId.set(basket.id, events)
  }

  const rows: Array<BasketPnLRow> = []

  for (const [basketId, events] of eventsByBasketId.entries()) {
    const basket = args.baskets.find((b) => b.id === basketId)
    if (!basket) continue

    const sortedEvents = events
      .slice()
      .sort((a, b) => a.at.getTime() - b.at.getTime())
    const first = sortedEvents.at(0)
    const last = sortedEvents.at(-1)
    if (!first || !last) continue

    let basketSeries: Array<BenchmarkPoint> = []
    try {
      basketSeries = await args.getBasketSeries({
        basket,
        days: daysWindowSince(first.at, nowMs),
      })
    } catch {
      basketSeries = []
    }

    let investedUsd = 0
    let valueUsd = 0

    for (const event of sortedEvents) {
      investedUsd += event.investedUsd

      const perf = basketSeries.length
        ? summarizePerformanceFromSeries({
            series: basketSeries,
            startAt: event.at,
          })
        : null

      const returnPct = perf?.returnPct ?? 0
      valueUsd += event.investedUsd * (1 + returnPct)
    }

    const pnlUsd = valueUsd - investedUsd
    const pnlPct = investedUsd > 0 ? (pnlUsd / investedUsd) * 100 : 0

    rows.push({
      basketId,
      basketName: basket.name,
      orderCount: sortedEvents.length,
      firstBuyAt: first.at,
      lastBuyAt: last.at,
      investedUsd: formatUsd(investedUsd),
      valueUsd: formatUsd(valueUsd),
      pnlUsd: formatUsd(pnlUsd),
      pnlPct: formatPct(pnlPct),
      balanceChanged: false,
      balanceChangedTokenIds: [],
    })
  }

  rows.sort((a, b) => b.lastBuyAt.getTime() - a.lastBuyAt.getTime())
  return rows
}
