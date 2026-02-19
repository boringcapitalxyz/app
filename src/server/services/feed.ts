import { summarizeSeriesPerformance } from './pnl.shared'

import type {
  BenchmarkPoint,
  BucketPerformanceSummary,
} from '@/shared/domain/types'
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
  return summarizeSeriesPerformance({
    series: args.series,
    startAt: args.startAt,
    interval: 'day',
  })
}
