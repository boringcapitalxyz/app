import type {
  BasketPerformanceSummary,
  BenchmarkPoint,
} from '@/shared/domain/types'

const DAY_MS = 24 * 60 * 60 * 1000

function dayKey(d: Date): string {
  return d.toISOString().slice(0, 10)
}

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
}): BasketPerformanceSummary | null {
  if (args.series.length === 0) return null

  const sorted = [...args.series].sort((a, b) => a.t.getTime() - b.t.getTime())

  const startKey = dayKey(args.startAt)
  const startIdx = sorted.findIndex((p) => dayKey(p.t) >= startKey)

  const startPoint =
    startIdx === -1 ? sorted[sorted.length - 1] : sorted[startIdx]
  const endPoint = sorted[sorted.length - 1]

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
