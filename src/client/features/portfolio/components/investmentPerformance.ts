import type { BenchmarkPoint, Bucket, Order } from '@/shared/domain/types'
import type { RangeKey } from '@/shared/range'
import { formatUtcHourKey, formatUtcYMD } from '@/shared/format'
import { rangeKeyFromDays } from '@/shared/range'
import { DAY_MS } from '@/shared/time'

export type SlicedInvestmentComparison = {
  bucket: Array<BenchmarkPoint>
  componentSeries: Array<{ assetId: string; points: Array<BenchmarkPoint> }>
  benchmarks: Array<{
    id: string
    label: string
    points: Array<BenchmarkPoint>
  }>
  range: RangeKey
}

export type InvestmentAssetPerformanceRow = {
  assetId: string
  symbol: string | null
  icon: string | null
  amountDisplay: string | null
  openPrice: number | null
  closePrice: number | null
  absoluteChange: number | null
  relativeChange: number | null
  investmentWeightBps: number
}

function normalizeDisplayAmount(
  value: string | null | undefined,
): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length ? trimmed : null
}

export function sliceComparisonToOpenCloseWindow(args: {
  comparison:
    | {
        bucket: Array<BenchmarkPoint>
        componentSeries: Array<{
          assetId: string
          points: Array<BenchmarkPoint>
        }>
        benchmarks: Array<{
          id: string
          label: string
          points: Array<BenchmarkPoint>
        }>
        interval?: 'day' | 'hour'
      }
    | null
    | undefined
  performanceStartAt?: Date | null
  performanceEndAt?: Date | null
  orderCreatedAt: Date
  nowMs?: number
}): SlicedInvestmentComparison | null {
  const { comparison } = args
  if (!comparison) return null

  const allBucket = comparison.bucket
  if (allBucket.length === 0) return null

  const interval = comparison.interval === 'hour' ? 'hour' : 'day'
  const keyFor = (t: Date) =>
    interval === 'hour' ? formatUtcHourKey(t) : formatUtcYMD(t)

  const openAt = args.performanceStartAt ?? args.orderCreatedAt
  const openKey = keyFor(openAt)
  const openPoint =
    allBucket.find((point) => keyFor(point.t) >= openKey) ?? allBucket[0]
  const openMs = openPoint.t.getTime()

  const rawEndMs = args.performanceEndAt?.getTime()
  const endMs =
    typeof rawEndMs === 'number' && Number.isFinite(rawEndMs)
      ? rawEndMs
      : (args.nowMs ?? Date.now())
  const bucket = allBucket.filter((point) => {
    const t = point.t.getTime()
    return t >= openMs && t <= endMs
  })
  if (bucket.length === 0) return null
  const closeMs = bucket[bucket.length - 1].t.getTime()

  const componentSeries = comparison.componentSeries.map((series) => ({
    ...series,
    points: series.points.filter((point) => {
      const t = point.t.getTime()
      return t >= openMs && t <= closeMs
    }),
  }))

  const benchmarks = comparison.benchmarks.map((series) => ({
    ...series,
    points: series.points.filter((point) => {
      const t = point.t.getTime()
      return t >= openMs && t <= closeMs
    }),
  }))

  const spanDays = Math.max(1, Math.ceil((closeMs - openMs) / DAY_MS) + 1)

  return {
    bucket,
    componentSeries,
    benchmarks,
    range: rangeKeyFromDays(spanDays),
  }
}

export function buildInvestmentAssetPerformanceRows(args: {
  legs: Order['quote']['legs']
  swapLegs: Order['swapLegs']
  componentSeries: Array<{ assetId: string; points: Array<BenchmarkPoint> }>
  fallbackComponents?: Bucket['components']
}): Array<InvestmentAssetPerformanceRow> {
  const pointsByAssetId = new Map(
    args.componentSeries.map((series) => [series.assetId, series.points]),
  )
  const fallbackTokenByAssetId = new Map(
    (args.fallbackComponents ?? []).map((component) => [
      component.assetId,
      component.token,
    ]),
  )

  return args.legs.map((leg, idx) => {
    const points = pointsByAssetId.get(leg.assetId) ?? []
    const fallbackToken = fallbackTokenByAssetId.get(leg.assetId)
    const open = points[0]?.valueUsd
    const close = points[points.length - 1]?.valueUsd
    const openPrice = Number.isFinite(open) ? open : null
    const closePrice = Number.isFinite(close) ? close : null
    const swapLeg = args.swapLegs.at(idx)
    const amountDisplay =
      normalizeDisplayAmount(swapLeg?.swapDetails?.amountOutFormatted) ??
      normalizeDisplayAmount(swapLeg?.amountOutFormatted) ??
      normalizeDisplayAmount(leg.estimatedOutAmountFormatted)

    let absoluteChange: number | null = null
    let relativeChange: number | null = null
    if (openPrice !== null && closePrice !== null) {
      absoluteChange = closePrice - openPrice
      if (openPrice > 0) {
        relativeChange = absoluteChange / openPrice
      }
    }

    const symbol =
      leg.token?.symbol.trim() || fallbackToken?.symbol.trim() || leg.assetId
    const icon = leg.token?.icon?.trim() || fallbackToken?.icon?.trim() || null

    return {
      assetId: leg.assetId,
      symbol,
      icon,
      amountDisplay,
      openPrice,
      closePrice,
      absoluteChange,
      relativeChange,
      investmentWeightBps: leg.weightBps,
    }
  })
}
