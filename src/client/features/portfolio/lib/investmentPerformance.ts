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
  openValueUsd: number | null
  closeValueUsd: number | null
  absoluteChange: number | null
  relativeChange: number | null
  investmentWeightBps: number
  valueSource: 'quote' | 'mark' | null
}

export type InvestmentCurrentHoldingDisplay = {
  assetId: string
  symbol: string
  icon: string | null
  amountFormatted: string
  markPriceUsd: number | null
  valueUsd: number | null
}

export type InvestmentSkippedLegDisplay = {
  assetId: string
  symbol?: string
  icon?: string
  reason: 'TOO_SMALL_OR_UNROUTABLE'
}

function parseFiniteDecimal(value: string | null | undefined): number | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed.length) return null
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed)) return null
  return parsed
}

function addMapValue(
  map: Map<string, number>,
  key: string,
  value: number | null,
): void {
  if (value === null) return
  map.set(key, (map.get(key) ?? 0) + value)
}

function normalizeDisplayAmount(
  value: string | null | undefined,
): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length ? trimmed : null
}

const DECIMAL_DISPLAY_RE = /^\d+(\.\d+)?$/

function sumDisplayAmounts(values: Array<string>): string | null {
  if (values.length === 0) return null

  let maxFractionDigits = 0
  for (const value of values) {
    if (!DECIMAL_DISPLAY_RE.test(value)) return null
    const dotIdx = value.indexOf('.')
    const fractionDigits = dotIdx === -1 ? 0 : value.length - dotIdx - 1
    if (fractionDigits > maxFractionDigits) {
      maxFractionDigits = fractionDigits
    }
  }

  let sum = 0n
  for (const value of values) {
    const [whole = '0', fractionRaw = ''] = value.split('.')
    const fraction = fractionRaw.padEnd(maxFractionDigits, '0')
    const combined = `${whole}${fraction}`.replace(/^0+(?=\d)/, '')
    sum += BigInt(combined.length > 0 ? combined : '0')
  }

  if (maxFractionDigits === 0) return sum.toString()

  const raw = sum.toString().padStart(maxFractionDigits + 1, '0')
  const whole = raw.slice(0, raw.length - maxFractionDigits)
  const fraction = raw.slice(raw.length - maxFractionDigits).replace(/0+$/, '')
  return fraction.length > 0 ? `${whole}.${fraction}` : whole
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
  closeQuoteLegs?: Order['quote']['legs']
  fallbackComponents?: Bucket['components']
  currentHoldings?: Array<InvestmentCurrentHoldingDisplay>
  skippedLegs?: Array<InvestmentSkippedLegDisplay>
}): Array<InvestmentAssetPerformanceRow> {
  const fallbackTokenByAssetId = new Map(
    (args.fallbackComponents ?? []).map((component) => [
      component.assetId,
      component.token,
    ]),
  )
  const fallbackWeightByAssetId = new Map(
    (args.fallbackComponents ?? []).map((component) => [
      component.assetId,
      component.weightBps,
    ]),
  )
  const currentHoldingByAssetId = new Map(
    (args.currentHoldings ?? []).map((holding) => [holding.assetId, holding]),
  )
  const skippedLegByAssetId = new Map(
    (args.skippedLegs ?? []).map((leg) => [leg.assetId, leg]),
  )

  const grouped = new Map<
    string,
    {
      symbol: string
      icon: string | null
      amountDisplays: Array<string>
      investmentWeightBps: number
    }
  >()

  for (const [idx, leg] of args.legs.entries()) {
    const swapLeg = args.swapLegs.at(idx)
    const fallbackToken = fallbackTokenByAssetId.get(leg.assetId)
    const currentHolding = currentHoldingByAssetId.get(leg.assetId)
    const skippedLeg = skippedLegByAssetId.get(leg.assetId)
    const symbol =
      leg.token?.symbol.trim() ||
      currentHolding?.symbol.trim() ||
      skippedLeg?.symbol?.trim() ||
      fallbackToken?.symbol.trim() ||
      leg.assetId
    const icon =
      leg.token?.icon?.trim() ||
      currentHolding?.icon?.trim() ||
      skippedLeg?.icon?.trim() ||
      fallbackToken?.icon?.trim() ||
      null
    const filledAmountDisplay =
      normalizeDisplayAmount(swapLeg?.swapDetails?.amountOutFormatted) ??
      normalizeDisplayAmount(swapLeg?.executedOutAmountFormatted) ??
      normalizeDisplayAmount(swapLeg?.quotedOutAmountFormatted) ??
      // Older in-memory/mock orders still use the pre-split field.
      normalizeDisplayAmount(swapLeg?.amountOutFormatted) ??
      normalizeDisplayAmount(leg.estimatedOutAmountFormatted)
    const investmentWeightBps =
      fallbackWeightByAssetId.get(leg.assetId) ?? leg.weightBps

    const existing = grouped.get(leg.assetId)
    if (!existing) {
      grouped.set(leg.assetId, {
        symbol,
        icon,
        amountDisplays: filledAmountDisplay ? [filledAmountDisplay] : [],
        investmentWeightBps,
      })
      continue
    }

    if (existing.symbol === leg.assetId && symbol !== leg.assetId) {
      existing.symbol = symbol
    }
    if (!existing.icon && icon) {
      existing.icon = icon
    }
    if (filledAmountDisplay) {
      existing.amountDisplays.push(filledAmountDisplay)
    }
  }

  const openSpendUsdByAssetId = new Map<string, number>()
  for (const leg of args.legs) {
    addMapValue(
      openSpendUsdByAssetId,
      leg.assetId,
      parseFiniteDecimal(leg.spendAmountUsd),
    )
  }

  const closeSpendUsdByAssetId = new Map<string, number>()
  for (const leg of args.closeQuoteLegs ?? []) {
    addMapValue(
      closeSpendUsdByAssetId,
      leg.assetId,
      parseFiniteDecimal(leg.spendAmountUsd),
    )
  }

  return Array.from(grouped.entries()).map(([assetId, row]) => {
    const currentHolding = currentHoldingByAssetId.get(assetId)
    const skippedLeg = skippedLegByAssetId.get(assetId)
    const openValueUsd = openSpendUsdByAssetId.get(assetId) ?? null
    const closeQuoteValueUsd = closeSpendUsdByAssetId.get(assetId) ?? null
    const estimatedValueUsd =
      skippedLeg &&
      typeof currentHolding?.valueUsd === 'number' &&
      Number.isFinite(currentHolding.valueUsd)
        ? currentHolding.valueUsd
        : null
    const closeValueUsd = closeQuoteValueUsd ?? estimatedValueUsd
    const amountDisplay =
      normalizeDisplayAmount(currentHolding?.amountFormatted) ??
      sumDisplayAmounts(row.amountDisplays)

    let absoluteChange: number | null = null
    let relativeChange: number | null = null
    if (openValueUsd !== null && closeValueUsd !== null) {
      absoluteChange = closeValueUsd - openValueUsd
      if (openValueUsd > 0) {
        relativeChange = absoluteChange / openValueUsd
      }
    }

    return {
      assetId,
      symbol: row.symbol,
      icon: row.icon,
      amountDisplay,
      openValueUsd,
      closeValueUsd,
      absoluteChange,
      relativeChange,
      investmentWeightBps: row.investmentWeightBps,
      valueSource:
        closeQuoteValueUsd !== null
          ? 'quote'
          : estimatedValueUsd !== null
            ? 'mark'
            : null,
    }
  })
}
