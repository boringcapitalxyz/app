import {
  bucketKey,
  bucketKeyToDate,
  currentBucketStartMs,
  intervalStepMs,
} from './timeBuckets'
import type { BenchmarkPoint } from '@/shared/domain/types'
import type { SeriesInterval } from '../domain'
import { DAY_MS, HOUR_MS } from '@/shared/time'

export function bucketClosePoints(
  points: Array<BenchmarkPoint>,
  interval: SeriesInterval,
): Array<BenchmarkPoint> {
  if (points.length === 0) return []

  const sorted = points.slice().sort((a, b) => a.t.getTime() - b.t.getTime())

  const byKey = new Map<string, BenchmarkPoint>()
  for (const p of sorted) {
    byKey.set(bucketKey(p.t, interval), p)
  }

  const keys = Array.from(byKey.keys()).sort()
  return keys.map((k) => {
    const p = byKey.get(k)
    if (!p) {
      throw new Error(`Missing bucket value for key: ${k}`)
    }
    return {
      t: bucketKeyToDate(k, interval),
      valueUsd: p.valueUsd,
    }
  })
}

export function pointsToMap(
  points: Array<BenchmarkPoint>,
  interval: SeriesInterval,
): Map<string, BenchmarkPoint> {
  const out = new Map<string, BenchmarkPoint>()
  for (const p of points) {
    out.set(bucketKey(p.t, interval), p)
  }
  return out
}

export function intersectKeys(keySets: Array<Iterable<string>>): Array<string> {
  const sets = keySets.map((set) => new Set(set))
  const first = sets.at(0)
  if (!first) return []

  const out: Array<string> = []
  for (const key of first) {
    if (sets.slice(1).every((set) => set.has(key))) out.push(key)
  }

  out.sort()
  return out
}

export function filterSeriesToKeys(
  points: Array<BenchmarkPoint>,
  keys: Array<string>,
  interval: SeriesInterval,
): Array<BenchmarkPoint> {
  const byKey = pointsToMap(points, interval)
  const out: Array<BenchmarkPoint> = []

  for (const key of keys) {
    const point = byKey.get(key)
    if (point) {
      out.push({ t: bucketKeyToDate(key, interval), valueUsd: point.valueUsd })
    }
  }

  return out
}

export function filterPointsToRecentDays(
  points: Array<BenchmarkPoint>,
  days: number,
): Array<BenchmarkPoint> {
  const sinceMs = Date.now() - Math.max(1, Math.trunc(days)) * DAY_MS
  return points.filter((p) => p.t.getTime() >= sinceMs)
}

export function syntheticSeries(args: {
  id: string
  days: number
  interval: SeriesInterval
  base: number
  amplitude: number
}): Array<BenchmarkPoint> {
  const steps = args.interval === 'hour' ? args.days * 24 : args.days
  const stepMs = args.interval === 'hour' ? HOUR_MS : DAY_MS

  const now = Date.now()
  const endAligned = Math.floor(now / stepMs) * stepMs
  const out: Array<BenchmarkPoint> = []

  let seed = 0
  for (const ch of args.id) seed = (seed + ch.charCodeAt(0)) % 997

  for (let i = steps - 1; i >= 0; i--) {
    const t = new Date(endAligned - i * stepMs)
    const wave = Math.sin((i + seed) / 5) * args.amplitude
    out.push({ t, valueUsd: args.base + wave })
  }

  return out
}

export function isSeriesStale(
  points: Array<BenchmarkPoint>,
  interval: SeriesInterval,
): boolean {
  const latest = points.at(-1)
  if (!latest) return true

  return (
    currentBucketStartMs(interval, latest.t.getTime()) <
    currentBucketStartMs(interval)
  )
}

export function resolveRefreshDays(args: {
  interval: SeriesInterval
  requestedDays: number
  points: Array<BenchmarkPoint>
}): number {
  const requestedDays = Math.max(1, Math.trunc(args.requestedDays))
  const latest = args.points.at(-1)
  if (!latest) return requestedDays

  const stepMs = intervalStepMs(args.interval)
  const latestBucketMs = currentBucketStartMs(args.interval, latest.t.getTime())
  const currentBucketMs = currentBucketStartMs(args.interval)
  if (latestBucketMs >= currentBucketMs) return 0

  const missingBuckets = Math.max(
    1,
    Math.ceil((currentBucketMs - latestBucketMs) / stepMs),
  )

  if (args.interval === 'hour') {
    const missingDays = Math.max(1, Math.ceil(missingBuckets / 24))
    return Math.max(1, Math.min(requestedDays, missingDays + 1))
  }

  return Math.max(1, Math.min(requestedDays, missingBuckets + 1))
}
