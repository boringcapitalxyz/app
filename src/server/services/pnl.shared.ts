import type { BucketPerformanceSummary } from '@/shared/domain/types'
import { formatUtcHourKey, formatUtcYMD } from '@/shared/format'

type SeriesPoint = {
  t: Date
  valueUsd: number
}

function pointKey(pointAt: Date, interval: 'day' | 'hour'): string {
  return interval === 'hour' ? formatUtcHourKey(pointAt) : formatUtcYMD(pointAt)
}

function normalizeFiniteNumber(value: number): number {
  return Number.isFinite(value) ? value : 0
}

export function summarizeSeriesPerformance(args: {
  series: Array<SeriesPoint>
  startAt: Date
  endAt?: Date
  interval?: 'day' | 'hour'
}): BucketPerformanceSummary | null {
  const interval = args.interval ?? 'day'
  const sorted = args.series
    .filter(
      (point) =>
        Number.isFinite(point.t.getTime()) && Number.isFinite(point.valueUsd),
    )
    .slice()
    .sort((a, b) => a.t.getTime() - b.t.getTime())

  if (sorted.length === 0) return null

  const startKey = pointKey(args.startAt, interval)
  const endTargetAt = args.endAt ?? sorted[sorted.length - 1].t
  const endKey = pointKey(endTargetAt, interval)

  const endPoint = (() => {
    for (let i = sorted.length - 1; i >= 0; i -= 1) {
      if (pointKey(sorted[i].t, interval) <= endKey) return sorted[i]
    }
    return null
  })()

  if (!endPoint) return null

  let startIdx = sorted.findIndex(
    (point) => pointKey(point.t, interval) >= startKey,
  )
  if (startIdx === -1) startIdx = sorted.length - 1

  let startPoint = sorted[startIdx]
  if (
    startIdx > 0 &&
    startKey <= endKey &&
    pointKey(startPoint.t, interval) === endKey
  ) {
    startPoint = sorted[startIdx - 1]
  }

  if (startPoint.t.getTime() > endPoint.t.getTime()) return null
  if (!Number.isFinite(startPoint.valueUsd) || startPoint.valueUsd <= 0)
    return null
  if (!Number.isFinite(endPoint.valueUsd)) return null

  return {
    startAt: startPoint.t,
    startValueUsd: startPoint.valueUsd,
    endAt: endPoint.t,
    endValueUsd: endPoint.valueUsd,
    returnPct: (endPoint.valueUsd - startPoint.valueUsd) / startPoint.valueUsd,
  }
}

export function computePnlPct(args: {
  investedUsd: number
  pnlUsd: number
}): number {
  const investedUsd = normalizeFiniteNumber(args.investedUsd)
  const pnlUsd = normalizeFiniteNumber(args.pnlUsd)
  if (investedUsd <= 0) return 0
  return (pnlUsd / investedUsd) * 100
}

export function computePnlFromInvestedAndReturn(args: {
  investedUsd: number
  returnPct: number
}): {
  investedUsd: number
  valueUsd: number
  pnlUsd: number
  pnlPct: number
} {
  const investedUsd = normalizeFiniteNumber(args.investedUsd)
  const returnPct = normalizeFiniteNumber(args.returnPct)

  const valueUsd = investedUsd * (1 + returnPct)
  const pnlUsd = valueUsd - investedUsd
  const pnlPct = computePnlPct({ investedUsd, pnlUsd })

  return {
    investedUsd,
    valueUsd,
    pnlUsd,
    pnlPct,
  }
}
