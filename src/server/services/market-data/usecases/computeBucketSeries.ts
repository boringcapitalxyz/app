import { MarketDataError } from '../errors'
import { intersectKeys, pointsToMap } from '../utils/seriesMath'
import { bucketKeyToDate } from '../utils/timeBuckets'
import type { BenchmarkPoint, Bucket } from '@/shared/domain/types'

import type { ComputeBucketSeriesDeps } from '../contracts'
import type { SeriesInterval } from '../domain'

export function createComputeBucketSeries(
  deps: ComputeBucketSeriesDeps,
): (args: { bucket: Bucket; days: number }) => Promise<Array<BenchmarkPoint>> {
  return async (args) => {
    const componentsKey = args.bucket.components
      .map((component) => `${component.assetId}:${component.weightBps}`)
      .join('|')

    return await deps.getOrSetCache({
      key: `bucket:${args.bucket.id}:${args.days}:${componentsKey}`,
      ttlMs: 5 * 60 * 1000,
      factory: async () => {
        const interval: SeriesInterval = 'day'
        const useDbFallback = deps.isLivePricesEnabled()

        const resolvedComponents = await Promise.all(
          args.bucket.components.map(async (component) => {
            const series = await deps.resolveComponentSeries({
              assetId: component.assetId,
              days: args.days,
              interval,
              useDbFallback,
            })
            return {
              component,
              points: series.points,
            }
          }),
        )

        const componentMaps = resolvedComponents.map((entry) => ({
          ...entry,
          byDay: pointsToMap(entry.points, interval),
        }))

        const missing = componentMaps
          .filter((entry) => entry.byDay.size === 0)
          .map((entry) => entry.component.assetId)

        if (missing.length > 0) {
          throw new MarketDataError({
            code: 'NO_DATA',
            message: `No price data for bucket components: ${missing.join(', ')}`,
            details: {
              bucketId: args.bucket.id,
              missingAssetIds: missing,
              interval,
            },
          })
        }

        const commonKeys = intersectKeys(
          componentMaps.map((s) => s.byDay.keys()),
        )
        if (commonKeys.length === 0) {
          const debug = componentMaps
            .map(
              (s) =>
                `${s.component.assetId}(${s.byDay.size}d:${Array.from(s.byDay.keys()).at(0) ?? 'n/a'}..${Array.from(s.byDay.keys()).at(-1) ?? 'n/a'})`,
            )
            .join(', ')

          throw new MarketDataError({
            code: 'NO_OVERLAP',
            message: `No overlapping price data to compute bucket series. ${debug}`,
            details: {
              bucketId: args.bucket.id,
              interval,
            },
          })
        }

        const totalWeightBps = componentMaps.reduce(
          (sum, entry) => sum + entry.component.weightBps,
          0,
        )

        if (totalWeightBps <= 0) {
          throw new MarketDataError({
            code: 'INVALID_BUCKET_WEIGHTS',
            message: 'Bucket has invalid weights',
            details: {
              bucketId: args.bucket.id,
              totalWeightBps,
            },
          })
        }

        const firstKey = commonKeys.at(0)
        if (!firstKey) return []

        const baseById = new Map<string, number>()
        for (const entry of componentMaps) {
          const base = entry.byDay.get(firstKey)?.valueUsd
          if (typeof base !== 'number' || !Number.isFinite(base) || base <= 0) {
            throw new MarketDataError({
              code: 'INVALID_BASE_PRICE',
              message: `Invalid base price for ${entry.component.assetId} on ${firstKey}`,
              details: {
                bucketId: args.bucket.id,
                assetId: entry.component.assetId,
                key: firstKey,
              },
            })
          }
          baseById.set(entry.component.assetId, base)
        }

        const out: Array<BenchmarkPoint> = []
        for (const key of commonKeys) {
          let valueUsd = 0
          for (const entry of componentMaps) {
            const point = entry.byDay.get(key)
            if (!point) continue
            const base = baseById.get(entry.component.assetId)
            if (base === undefined) continue
            valueUsd +=
              ((point.valueUsd / base) * entry.component.weightBps) /
              totalWeightBps
          }

          out.push({ t: bucketKeyToDate(key, interval), valueUsd })
        }

        return out
      },
    })
  }
}
