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

function deriveUnitPrice(
  numerator: number | undefined,
  denominator: number | undefined,
): number | null {
  if (typeof numerator !== 'number' || !Number.isFinite(numerator)) return null
  if (typeof denominator !== 'number' || !Number.isFinite(denominator)) {
    return null
  }
  if (numerator <= 0 || denominator <= 0) return null
  return numerator / denominator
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
    const symbol =
      leg.token?.symbol.trim() || fallbackToken?.symbol.trim() || leg.assetId
    const icon = leg.token?.icon?.trim() || fallbackToken?.icon?.trim() || null
    const amountDisplay =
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
        amountDisplays: amountDisplay ? [amountDisplay] : [],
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
    if (amountDisplay) {
      existing.amountDisplays.push(amountDisplay)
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

  const openAmountOutByAssetId = new Map<string, number>()
  for (const leg of args.swapLegs) {
    addMapValue(
      openAmountOutByAssetId,
      leg.destinationAssetId,
      parseFiniteDecimal(leg.swapDetails?.amountOutFormatted) ??
        parseFiniteDecimal(leg.executedOutAmountFormatted) ??
        parseFiniteDecimal(leg.quotedOutAmountFormatted) ??
        // Older in-memory/mock orders still use the pre-split field.
        parseFiniteDecimal(leg.amountOutFormatted),
    )
  }

  const closeSpendUsdByAssetId = new Map<string, number>()
  const closeSpendAmountByAssetId = new Map<string, number>()
  for (const leg of args.closeQuoteLegs ?? []) {
    addMapValue(
      closeSpendUsdByAssetId,
      leg.assetId,
      parseFiniteDecimal(leg.spendAmountUsd),
    )
    addMapValue(
      closeSpendAmountByAssetId,
      leg.assetId,
      parseFiniteDecimal(leg.spendAmount),
    )
  }

  return Array.from(grouped.entries()).map(([assetId, row]) => {
    const openPrice = deriveUnitPrice(
      openSpendUsdByAssetId.get(assetId),
      openAmountOutByAssetId.get(assetId),
    )
    const closePrice = deriveUnitPrice(
      closeSpendUsdByAssetId.get(assetId),
      closeSpendAmountByAssetId.get(assetId),
    )
    const amountDisplay = sumDisplayAmounts(row.amountDisplays)
    const amount = parseFiniteDecimal(amountDisplay)

    let absoluteChange: number | null = null
    let relativeChange: number | null = null
    if (openPrice !== null && closePrice !== null) {
      const priceDelta = closePrice - openPrice
      if (amount !== null && amount > 0) {
        absoluteChange = priceDelta * amount
      }
      if (openPrice > 0) {
        relativeChange = priceDelta / openPrice
      }
    }

    return {
      assetId,
      symbol: row.symbol,
      icon: row.icon,
      amountDisplay,
      openPrice,
      closePrice,
      absoluteChange,
      relativeChange,
      investmentWeightBps: row.investmentWeightBps,
    }
  })
}
