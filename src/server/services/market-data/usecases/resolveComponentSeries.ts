import { MarketDataError } from '../errors'
import {
  COINGECKO_RATE_LIMIT_COOLDOWN_MS,
  coinGeckoCooldownKey,
} from '../state/cooldownStore'
import {
  isSeriesStale,
  resolveRefreshDays,
  syntheticSeries,
} from '../utils/seriesMath'
import { currentBucketStartMs, intervalStepMs } from '../utils/timeBuckets'
import type { BenchmarkPoint } from '@/shared/domain/types'

import type {
  ResolveComponentSeriesDeps,
  ResolveComponentSeriesFn,
} from '../contracts'
import type {
  PriceSource,
  SeriesInterval,
  SeriesResolutionResult,
} from '../domain'
import { logger } from '@/server/lib/logger'

function toResolution(args: {
  points: Array<BenchmarkPoint>
  source: PriceSource
  interval: SeriesInterval
  usedFallbacks?: Array<PriceSource>
  refreshed?: boolean
}): SeriesResolutionResult {
  const freshness =
    args.source === 'synthetic' || args.source === 'oneclick_synthetic'
      ? 'synthetic'
      : isSeriesStale(args.points, args.interval)
        ? 'stale'
        : 'fresh'

  return {
    points: args.points,
    source: args.source,
    freshness,
    metadata: {
      usedFallbacks: args.usedFallbacks ?? [],
      refreshed: args.refreshed ?? false,
    },
  }
}

function mapCoinGeckoError(args: {
  err: unknown
  deps: ResolveComponentSeriesDeps
  assetId: string
  coinId: string
  interval: SeriesInterval
}): MarketDataError {
  if (args.deps.isCoinGeckoRateLimitedError(args.err)) {
    return new MarketDataError({
      code: 'RATE_LIMITED',
      message:
        args.err instanceof Error
          ? args.err.message
          : `CoinGecko rate limited for ${args.coinId}`,
      details: {
        assetId: args.assetId,
        coinId: args.coinId,
        interval: args.interval,
      },
      cause: args.err,
    })
  }

  return new MarketDataError({
    code: 'UPSTREAM_UNAVAILABLE',
    message:
      args.err instanceof Error
        ? args.err.message
        : `Failed to resolve market data for ${args.assetId}`,
    details: {
      assetId: args.assetId,
      coinId: args.coinId,
      interval: args.interval,
    },
    cause: args.err,
  })
}

function hasCoverageGap(args: {
  points: Array<BenchmarkPoint>
  interval: SeriesInterval
  days: number
}): boolean {
  const first = args.points.at(0)
  if (!first) return true

  const days = Math.max(1, Math.trunc(args.days))
  const requiredStartMs =
    currentBucketStartMs(args.interval) -
    (days - 1) * intervalStepMs(args.interval)
  const firstBucketStartMs = currentBucketStartMs(
    args.interval,
    first.t.getTime(),
  )

  return firstBucketStartMs > requiredStartMs
}

export function createResolveComponentSeries(
  deps: ResolveComponentSeriesDeps,
): ResolveComponentSeriesFn {
  return async (args) => {
    const coinId =
      (await deps
        .getCoinGeckoIdForAssetIdFromRegistry(args.assetId)
        .catch(() => undefined)) ?? deps.getCoinGeckoIdForAssetId(args.assetId)

    if (!deps.isLivePricesEnabled()) {
      if (!coinId) {
        return toResolution({
          points: [],
          source: 'none',
          interval: args.interval,
        })
      }

      const benchmark = await deps.resolveBenchmarkSeries({
        benchmarkId: coinId,
        days: args.days,
        interval: args.interval,
      })

      return toResolution({
        points: benchmark.series.points,
        source:
          benchmark.source === 'none'
            ? 'synthetic'
            : benchmark.source === 'stooq'
              ? 'coingecko'
              : benchmark.source,
        interval: args.interval,
        usedFallbacks: benchmark.metadata.usedFallbacks,
        refreshed: benchmark.metadata.refreshed,
      })
    }

    const days = Math.max(1, Math.trunc(args.days))
    const usedFallbacks: Array<PriceSource> = []
    let refreshed = false

    let appDbPoints: Array<BenchmarkPoint> = []
    if (args.useDbFallback) {
      try {
        appDbPoints = await deps.getAppDbTokenSeries({
          assetId: args.assetId,
          days,
          interval: args.interval,
        })
      } catch {
        appDbPoints = []
      }
    }
    const needsCoverageBackfill =
      args.useDbFallback &&
      hasCoverageGap({
        points: appDbPoints,
        interval: args.interval,
        days,
      })

    let coingeckoError: unknown | undefined
    let shouldTryDbDataFallback = false
    let coinGeckoPoints: Array<BenchmarkPoint> = []

    if (coinId) {
      const refreshDays = resolveRefreshDays({
        interval: args.interval,
        requestedDays: days,
        points: appDbPoints,
      })
      const coinGeckoDays = needsCoverageBackfill ? days : refreshDays

      if (needsCoverageBackfill) {
        logger.info({
          event: 'component_series_coverage_gap_detected',
          assetId: args.assetId,
          coinId,
          interval: args.interval,
          requestedDays: days,
          coverageDaysBefore: appDbPoints.length,
        })
      }

      if (coinGeckoDays > 0) {
        const cooldownKey = coinGeckoCooldownKey({
          scope: 'component',
          id: coinId,
          interval: args.interval,
        })

        if (!deps.cooldownStore.isInCooldown(cooldownKey)) {
          if (needsCoverageBackfill) {
            logger.info({
              event: 'component_series_coverage_backfill_attempted',
              assetId: args.assetId,
              coinId,
              interval: args.interval,
              requestedDays: days,
              coverageDaysBefore: appDbPoints.length,
              fetchDays: coinGeckoDays,
            })
          }
          try {
            coinGeckoPoints = await deps.getCoinGeckoSeries({
              coinId,
              days: coinGeckoDays,
              interval: args.interval,
            })
            if (coinGeckoPoints.length > 0) {
              usedFallbacks.push('coingecko')
              refreshed = true
              try {
                await deps.upsertIntentTokenPricePoints({
                  tokenId: args.assetId,
                  interval: args.interval === 'hour' ? '1h' : '1d',
                  source: 'coingecko',
                  points: coinGeckoPoints,
                })
              } catch {
                // Best effort persistence.
              }

              if (needsCoverageBackfill) {
                logger.info({
                  event: 'component_series_coverage_backfill_succeeded',
                  assetId: args.assetId,
                  coinId,
                  interval: args.interval,
                  requestedDays: days,
                  coverageDaysBefore: appDbPoints.length,
                  fetchedPoints: coinGeckoPoints.length,
                })
              }
            }
          } catch (err) {
            coingeckoError = err
            shouldTryDbDataFallback = deps.isCoinGeckoRateLimitedError(err)
            if (needsCoverageBackfill) {
              logger.warn({
                event: 'component_series_coverage_backfill_failed',
                assetId: args.assetId,
                coinId,
                interval: args.interval,
                requestedDays: days,
                coverageDaysBefore: appDbPoints.length,
                reason: shouldTryDbDataFallback
                  ? 'coingecko_rate_limited'
                  : 'coingecko_error',
                error: err instanceof Error ? err.message : String(err),
              })
            }
            if (shouldTryDbDataFallback) {
              deps.cooldownStore.setCooldown(
                cooldownKey,
                COINGECKO_RATE_LIMIT_COOLDOWN_MS,
              )
            }
            if (!args.useDbFallback) {
              throw mapCoinGeckoError({
                err,
                deps,
                assetId: args.assetId,
                coinId,
                interval: args.interval,
              })
            }
          }
        } else {
          shouldTryDbDataFallback = true
          if (needsCoverageBackfill) {
            logger.warn({
              event: 'component_series_coverage_backfill_failed',
              assetId: args.assetId,
              coinId,
              interval: args.interval,
              requestedDays: days,
              coverageDaysBefore: appDbPoints.length,
              reason: 'coingecko_cooldown_active',
            })
          }
        }
      }
    }

    if (args.useDbFallback) {
      if (coinGeckoPoints.length > 0) {
        try {
          const refreshedAppDbPoints = await deps.getAppDbTokenSeries({
            assetId: args.assetId,
            days,
            interval: args.interval,
          })
          if (refreshedAppDbPoints.length > 0) {
            return toResolution({
              points: refreshedAppDbPoints,
              source: 'appdb',
              interval: args.interval,
              usedFallbacks,
              refreshed,
            })
          }
        } catch {
          // Fall through to in-memory CoinGecko points.
        }

        return toResolution({
          points: coinGeckoPoints,
          source: 'coingecko',
          interval: args.interval,
          usedFallbacks,
          refreshed,
        })
      }

      if (appDbPoints.length > 0) {
        return toResolution({
          points: appDbPoints,
          source: 'appdb',
          interval: args.interval,
          usedFallbacks,
          refreshed,
        })
      }
    } else if (coinGeckoPoints.length > 0) {
      return toResolution({
        points: coinGeckoPoints,
        source: 'coingecko',
        interval: args.interval,
        usedFallbacks,
        refreshed,
      })
    }

    if (args.useDbFallback && shouldTryDbDataFallback) {
      try {
        const dbDataPoints = await deps.getDbDataTokenSeries({
          assetId: args.assetId,
          days,
          interval: args.interval,
        })
        if (dbDataPoints.length > 0) {
          return toResolution({
            points: dbDataPoints,
            source: 'dbdata',
            interval: args.interval,
            usedFallbacks: [...usedFallbacks, 'dbdata'],
            refreshed,
          })
        }
      } catch {
        // Fall through to 1Click fallback.
      }
    }

    try {
      const oneClickPrice = await deps.getOneClickTokenPrice(args.assetId)
      if (oneClickPrice !== undefined) {
        return toResolution({
          points: syntheticSeries({
            id: args.assetId,
            days: args.days,
            interval: args.interval,
            base: oneClickPrice,
            amplitude: 0,
          }),
          source: 'oneclick_synthetic',
          interval: args.interval,
          usedFallbacks,
          refreshed,
        })
      }
    } catch {
      // Best effort fallback only.
    }

    if (coingeckoError && !args.useDbFallback && coinId) {
      throw mapCoinGeckoError({
        err: coingeckoError,
        deps,
        assetId: args.assetId,
        coinId,
        interval: args.interval,
      })
    }

    if (!coinId && !args.useDbFallback) {
      throw new MarketDataError({
        code: 'NO_MAPPING',
        message: `No CoinGecko mapping for assetId: ${args.assetId}`,
        details: { assetId: args.assetId, interval: args.interval },
      })
    }

    return toResolution({
      points: [],
      source: 'none',
      interval: args.interval,
      usedFallbacks,
      refreshed,
    })
  }
}
