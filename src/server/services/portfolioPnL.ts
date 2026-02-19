import { daysWindowSince, summarizePerformanceFromSeries } from './feed'
import { computePnlFromInvestedAndReturn, computePnlPct } from './pnl.shared'

import type {
  BenchmarkPoint,
  Bucket,
  BucketPnLRow,
  Order,
} from '@/shared/domain/types'
import { formatPct, formatUsd, parseUsd, parseUsdNumber } from '@/shared/format'

type IntentsBalancesResult = {
  balances: Record<string, string>
  errors?: Array<{ tokenId: string; message: string }>
}

type IndexedQuote = {
  destinationAssetId: string
  timestamp: Date
  amountInUsd: number
}

function parseBaseUnits(raw: string | undefined): bigint {
  if (!raw) return 0n
  try {
    return BigInt(raw)
  } catch {
    return 0n
  }
}

export async function computeBucketPnLRows(args: {
  intentsAccountId: string
  orders: Array<Order>
  bucketNameById: Map<string, string>
  getBucketSeries: (args: {
    bucket: Bucket
    days: number
  }) => Promise<Array<BenchmarkPoint>>
  getIntentsBalances: (args: {
    intentsAccountId: string
    tokenIds: Array<string>
  }) => Promise<IntentsBalancesResult>
  nowMs?: number
}): Promise<Array<BucketPnLRow>> {
  const nowMs = args.nowMs ?? Date.now()

  const successOrders = args.orders.filter(
    (o) =>
      o.intentsAccountId === args.intentsAccountId && o.status === 'SUCCESS',
  )
  if (successOrders.length === 0) return []

  const ordersByBucketId = new Map<string, Array<Order>>()
  for (const order of successOrders) {
    const existing = ordersByBucketId.get(order.bucketId) ?? []
    existing.push(order)
    ordersByBucketId.set(order.bucketId, existing)
  }

  const rows: Array<BucketPnLRow> = []

  for (const [bucketId, orders] of ordersByBucketId.entries()) {
    const sortedOrders = orders
      .slice()
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    const first = sortedOrders.at(0)
    const last = sortedOrders.at(-1)
    if (!first || !last) continue

    const bucketName = args.bucketNameById.get(bucketId) ?? bucketId

    const snapshotBucket: Bucket = {
      id: bucketId,
      name: bucketName,
      description: 'User bucket',
      riskTag: 'custom',
      benchmarkIds: ['bitcoin', 'sp500'],
      components: first.quote.legs.map((l) => ({
        assetId: l.assetId,
        weightBps: l.weightBps,
      })),
    }

    let bucketSeries: Array<BenchmarkPoint> = []
    try {
      bucketSeries = await args.getBucketSeries({
        bucket: snapshotBucket,
        days: daysWindowSince(first.createdAt, nowMs),
      })
    } catch {
      bucketSeries = []
    }

    let investedUsd = 0
    let valueUsd = 0

    for (const order of sortedOrders) {
      const orderInvestedUsd = order.quote.legs.reduce(
        (sum, leg) => sum + parseUsd(leg.spendAmountUsd),
        0,
      )

      investedUsd += orderInvestedUsd

      const perf = bucketSeries.length
        ? summarizePerformanceFromSeries({
            series: bucketSeries,
            startAt: order.createdAt,
          })
        : null

      const returnPct = perf?.returnPct ?? 0
      const orderPnl = computePnlFromInvestedAndReturn({
        investedUsd: orderInvestedUsd,
        returnPct,
      })
      valueUsd += orderPnl.valueUsd
    }

    const pnlUsd = valueUsd - investedUsd
    const pnlPct = computePnlPct({ investedUsd, pnlUsd })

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
      bucketId,
      bucketName,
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

export async function computeBucketPnLRowsFromIndexedQuotes(args: {
  buckets: Array<Bucket>
  quotes: Array<IndexedQuote>
  getBucketSeries: (args: {
    bucket: Bucket
    days: number
  }) => Promise<Array<BenchmarkPoint>>
  nowMs?: number
}): Promise<Array<BucketPnLRow>> {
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

  const bucketsByExactKey = new Map<string, Bucket>()

  for (const bucket of args.buckets) {
    const tokenIds = bucket.components.map((c) => c.assetId).filter(Boolean)
    const key = tokenIds.slice().sort().join('|')
    if (key) bucketsByExactKey.set(key, bucket)
  }

  const quotesBySecond = new Map<number, Array<IndexedQuote>>()
  for (const quote of quotes) {
    const sec = Math.floor(quote.timestamp.getTime() / 1000)
    const list = quotesBySecond.get(sec) ?? []
    list.push(quote)
    quotesBySecond.set(sec, list)
  }

  const eventsByBucketId = new Map<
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
    let bucket = bucketsByExactKey.get(exactKey)

    if (!bucket) {
      let best: Bucket | null = null
      for (const candidate of args.buckets) {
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
      bucket = best ?? undefined
    }

    if (!bucket) continue

    const bucketTokenIds = new Set(
      bucket.components.map((c) => c.assetId).filter(Boolean),
    )
    const investedUsd = groupQuotes.reduce(
      (sum, q) =>
        bucketTokenIds.has(q.destinationAssetId)
          ? sum + parseUsdNumber(q.amountInUsd)
          : sum,
      0,
    )
    if (investedUsd <= 0) continue

    const events = eventsByBucketId.get(bucket.id) ?? []
    events.push({ at, investedUsd })
    eventsByBucketId.set(bucket.id, events)
  }

  const rows: Array<BucketPnLRow> = []

  for (const [bucketId, events] of eventsByBucketId.entries()) {
    const bucket = args.buckets.find((b) => b.id === bucketId)
    if (!bucket) continue

    const sortedEvents = events
      .slice()
      .sort((a, b) => a.at.getTime() - b.at.getTime())
    const first = sortedEvents.at(0)
    const last = sortedEvents.at(-1)
    if (!first || !last) continue

    let bucketSeries: Array<BenchmarkPoint> = []
    try {
      bucketSeries = await args.getBucketSeries({
        bucket,
        days: daysWindowSince(first.at, nowMs),
      })
    } catch {
      bucketSeries = []
    }

    let investedUsd = 0
    let valueUsd = 0

    for (const event of sortedEvents) {
      investedUsd += event.investedUsd

      const perf = bucketSeries.length
        ? summarizePerformanceFromSeries({
            series: bucketSeries,
            startAt: event.at,
          })
        : null

      const returnPct = perf?.returnPct ?? 0
      const eventPnl = computePnlFromInvestedAndReturn({
        investedUsd: event.investedUsd,
        returnPct,
      })
      valueUsd += eventPnl.valueUsd
    }

    const pnlUsd = valueUsd - investedUsd
    const pnlPct = computePnlPct({ investedUsd, pnlUsd })

    rows.push({
      bucketId,
      bucketName: bucket.name,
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
