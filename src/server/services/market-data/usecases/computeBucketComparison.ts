import { MarketDataError } from '../errors'
import { filterSeriesToKeys, pointsToMap } from '../utils/seriesMath'
import { bucketKeyToDate } from '../utils/timeBuckets'
import type {
  BenchmarkPoint,
  Bucket,
  BucketComponentSeries,
} from '@/shared/domain/types'

import type {
  BucketComparisonResult,
  ComputeBucketComparisonDeps,
} from '../contracts'
import type { SeriesInterval } from '../domain'

export function createComputeBucketComparison(
  deps: ComputeBucketComparisonDeps,
): (args: {
  bucket: Bucket
  days?: number
  interval?: SeriesInterval
}) => Promise<BucketComparisonResult> {
  return async (args) => {
    const days = args.days ?? 30
    const interval = args.interval ?? 'day'
    const useDbFallback = deps.isLivePricesEnabled()

    if (args.bucket.components.length === 0) {
      throw new MarketDataError({
        code: 'NO_DATA',
        message: 'Bucket has no components',
        details: { bucketId: args.bucket.id },
      })
    }

    const rawComponentSeries = await Promise.all(
      args.bucket.components.map(async (component) => {
        const series = await deps.resolveComponentSeries({
          assetId: component.assetId,
          days,
          interval,
          useDbFallback,
        })

        return {
          component,
          points: series.points,
        }
      }),
    )

    const componentMaps = rawComponentSeries.map((entry) => ({
      ...entry,
      byKey: pointsToMap(entry.points, interval),
    }))

    const missing = componentMaps
      .filter((entry) => entry.byKey.size === 0)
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

    const benchmarkSeries = await Promise.all(
      args.bucket.benchmarkIds.map(async (benchmarkId) =>
        deps.resolveBenchmarkSeries({
          benchmarkId,
          days,
          interval,
        }),
      ),
    )

    const orderedComponentByKey = componentMaps.map((entry) => ({
      component: entry.component,
      orderedByKey: Array.from(entry.byKey.entries()).sort(([a], [b]) =>
        a.localeCompare(b),
      ),
    }))

    let latestComponentStartKey = orderedComponentByKey[0].orderedByKey[0][0]
    for (const component of orderedComponentByKey) {
      const startKey = component.orderedByKey[0][0]
      if (startKey > latestComponentStartKey) {
        latestComponentStartKey = startKey
      }
    }

    const alignedKeySet = new Set<string>()
    for (const component of orderedComponentByKey) {
      for (const [key] of component.orderedByKey) {
        if (key >= latestComponentStartKey) alignedKeySet.add(key)
      }
    }

    const alignedKeys = Array.from(alignedKeySet).sort()
    if (alignedKeys.length === 0) {
      throw new MarketDataError({
        code: 'NO_OVERLAP',
        message: 'No overlapping timestamps between bucket components',
        details: {
          bucketId: args.bucket.id,
          interval,
        },
      })
    }

    const filledComponentSeries: Array<BucketComponentSeries> =
      orderedComponentByKey.map((component) => {
        const points: Array<BenchmarkPoint> = []
        let idx = 0
        let lastValueUsd: number | undefined

        for (const key of alignedKeys) {
          while (
            idx < component.orderedByKey.length &&
            component.orderedByKey[idx][0] <= key
          ) {
            lastValueUsd = component.orderedByKey[idx][1].valueUsd
            idx += 1
          }

          if (lastValueUsd === undefined) {
            throw new MarketDataError({
              code: 'NO_DATA',
              message: `No price data for ${component.component.assetId} on or before ${key}`,
              details: {
                bucketId: args.bucket.id,
                assetId: component.component.assetId,
                interval,
                key,
              },
            })
          }

          points.push({
            t: bucketKeyToDate(key, interval),
            valueUsd: lastValueUsd,
          })
        }

        return {
          assetId: component.component.assetId,
          points,
        }
      })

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

    const baseById = new Map<string, number>()
    for (const component of filledComponentSeries) {
      const base = component.points[0]?.valueUsd
      if (!Number.isFinite(base) || base <= 0) {
        throw new MarketDataError({
          code: 'INVALID_BASE_PRICE',
          message: `Invalid base price for ${component.assetId}`,
          details: {
            bucketId: args.bucket.id,
            assetId: component.assetId,
          },
        })
      }
      baseById.set(component.assetId, base)
    }

    const weightById = new Map(
      componentMaps.map(
        (entry) =>
          [entry.component.assetId, entry.component.weightBps] as const,
      ),
    )

    const bucket: Array<BenchmarkPoint> = alignedKeys.map((key, index) => {
      let valueUsd = 0
      for (const component of filledComponentSeries) {
        const base = baseById.get(component.assetId)
        if (!base) continue
        const weight = weightById.get(component.assetId) ?? 0
        if (weight <= 0) continue

        valueUsd +=
          ((component.points[index].valueUsd / base) * weight) / totalWeightBps
      }

      return { t: bucketKeyToDate(key, interval), valueUsd }
    })

    let asOf: Date | undefined
    let bucketWithLive = bucket
    let componentSeriesWithLive = filledComponentSeries

    try {
      const liveSnapshot = await deps.getMarkPriceSnapshotByAssetId({
        assetIds: filledComponentSeries.map((component) => component.assetId),
        includeChange: false,
      })
      asOf = liveSnapshot.asOf

      const lastBucketPoint = bucket.at(-1)
      const shouldTryAppend =
        lastBucketPoint !== undefined &&
        asOf.getTime() > lastBucketPoint.t.getTime()
      if (shouldTryAppend) {
        const livePriceByAssetId = new Map<string, number>()
        let hasAllLivePrices = true

        for (const component of filledComponentSeries) {
          const livePriceEntry = liveSnapshot.pricesByAssetId[component.assetId]
          const livePrice = livePriceEntry?.priceUsd
          if (typeof livePrice !== 'number' || !Number.isFinite(livePrice)) {
            hasAllLivePrices = false
            break
          }
          livePriceByAssetId.set(component.assetId, livePrice)
        }

        if (hasAllLivePrices) {
          const liveAsOf = liveSnapshot.asOf

          componentSeriesWithLive = filledComponentSeries.map((component) => ({
            ...component,
            points: [
              ...component.points,
              {
                t: liveAsOf,
                valueUsd: livePriceByAssetId.get(component.assetId) ?? 0,
              },
            ],
          }))

          let liveBucketValue = 0
          for (const [assetId, weight] of weightById.entries()) {
            if (weight <= 0) continue
            const base = baseById.get(assetId)
            if (!base || !Number.isFinite(base) || base <= 0) continue

            const livePrice = livePriceByAssetId.get(assetId)
            if (
              typeof livePrice !== 'number' ||
              !Number.isFinite(livePrice) ||
              livePrice <= 0
            ) {
              continue
            }

            liveBucketValue += ((livePrice / base) * weight) / totalWeightBps
          }

          bucketWithLive = [
            ...bucket,
            {
              t: liveAsOf,
              valueUsd: liveBucketValue,
            },
          ]
        }
      }
    } catch {
      // Best-effort append only.
    }

    return {
      days,
      interval,
      asOf,
      bucket: bucketWithLive,
      componentSeries: componentSeriesWithLive,
      benchmarks: benchmarkSeries.map((series) => ({
        ...series.series,
        points: filterSeriesToKeys(series.series.points, alignedKeys, interval),
      })),
    }
  }
}
