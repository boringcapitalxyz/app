import type {
  BenchmarkPoint,
  BucketPerformanceSummary,
} from '@/shared/domain/types'
import { formatUtcYMD } from '@/shared/format'
import { DAY_MS } from '@/shared/time'

export function daysWindowSince(
  createdAt: Date,
  nowMs: number = Date.now(),
  maxDays: number = 365,
): number {
  const createdMs = createdAt.getTime()
  if (!Number.isFinite(createdMs)) return 1

  const ageMs = Math.max(0, nowMs - createdMs)
  const ageDays = Math.ceil(ageMs / DAY_MS) + 1

  return Math.max(1, Math.min(maxDays, ageDays))
}

export function summarizePerformanceFromSeries(args: {
  series: Array<BenchmarkPoint>
  startAt: Date
}): BucketPerformanceSummary | null {
  if (args.series.length === 0) return null

  const sorted = [...args.series].sort((a, b) => a.t.getTime() - b.t.getTime())

  const startKey = formatUtcYMD(args.startAt)
  const startIdx = sorted.findIndex((p) => formatUtcYMD(p.t) >= startKey)

  const endPoint = sorted[sorted.length - 1]
  const endKey = formatUtcYMD(endPoint.t)

  let startPoint =
    startIdx === -1 ? sorted[sorted.length - 1] : sorted[startIdx]

  // Daily series points are bucketed to `YYYY-MM-DDT00:00:00Z`. When an order is
  // created on the most recent day in the series, `startPoint` and `endPoint`
  // often resolve to the same bucket, which makes *everything* look like 0%.
  // Use the previous bucket as a best-effort baseline so same-day orders show
  // meaningful movement (day-to-day) instead of a misleading 0%.
  if (startKey === endKey && sorted.length > 1) {
    startPoint = sorted[sorted.length - 2]
  }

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
