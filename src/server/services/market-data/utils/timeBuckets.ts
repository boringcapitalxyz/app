import type { SeriesInterval } from '../domain'
import { formatUtcHourKey, formatUtcYMD } from '@/shared/format'
import { DAY_MS, HOUR_MS } from '@/shared/time'

export function bucketKey(d: Date, interval: SeriesInterval): string {
  return interval === 'hour' ? formatUtcHourKey(d) : formatUtcYMD(d)
}

export function bucketKeyToDate(key: string, interval: SeriesInterval): Date {
  return interval === 'hour'
    ? new Date(`${key}:00:00Z`)
    : new Date(`${key}T00:00:00Z`)
}

export function intervalStepMs(interval: SeriesInterval): number {
  return interval === 'hour' ? HOUR_MS : DAY_MS
}

export function currentBucketStartMs(
  interval: SeriesInterval,
  nowMs: number = Date.now(),
): number {
  const stepMs = intervalStepMs(interval)
  return Math.floor(nowMs / stepMs) * stepMs
}
