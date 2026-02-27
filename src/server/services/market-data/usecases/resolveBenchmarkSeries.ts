import { MarketDataError } from '../errors'
import {
  COINGECKO_RATE_LIMIT_COOLDOWN_MS,
  coinGeckoCooldownKey,
} from '../state/cooldownStore'
import {
  bucketClosePoints,
  filterPointsToRecentDays,
  isSeriesStale,
  resolveRefreshDays,
  syntheticSeries,
} from '../utils/seriesMath'
import type { BenchmarkSeriesResolution, PriceSource } from '../domain'
import type {
  ResolveBenchmarkSeriesDeps,
  ResolveBenchmarkSeriesFn,
} from '../contracts'
import type { BenchmarkPoint } from '@/shared/domain/types'
import { DAY_MS } from '@/shared/time'

type BenchmarkSource = {
  kind: 'coingecko'
  coinId: string
  label?: string
  syntheticBase?: number
  syntheticAmplitude?: number
}

const BENCHMARK_COINGECKO_CONFIG: Partial<
  Record<
    string,
    {
      coinId: string
      label: string
      syntheticBase: number
      syntheticAmplitude: number
    }
  >
> = {
  bitcoin: {
    coinId: 'bitcoin',
    label: 'BTC',
    syntheticBase: 40_000,
    syntheticAmplitude: 100,
  },
  ethereum: {
    coinId: 'ethereum',
    label: 'ETH',
    syntheticBase: 1_000,
    syntheticAmplitude: 100,
  },
  sp500: {
    coinId: 'spdr-s-p-500-etf-ondo-tokenized-etf',
    label: 'S&P 500',
    syntheticBase: 5_000,
    syntheticAmplitude: 100,
  },
  gold: {
    coinId: 'tether-gold',
    label: 'Tether Gold',
    syntheticBase: 2_000,
    syntheticAmplitude: 50,
  },
}

const SP500_DAILY_ALLOWED_SOURCES = ['manual', 'stooq']

function normalizeBenchmarkId(id: string): string {
  if (id === 'btc') return 'bitcoin'
  return id
}

function resolveBenchmarkSource(id: string): BenchmarkSource {
  const normalized = normalizeBenchmarkId(id)
  const config = BENCHMARK_COINGECKO_CONFIG[normalized]
  if (config) {
    return {
      kind: 'coingecko',
      coinId: config.coinId,
      label: config.label,
      syntheticBase: config.syntheticBase,
      syntheticAmplitude: config.syntheticAmplitude,
    }
  }

  return { kind: 'coingecko', coinId: normalized }
}

async function resolveBenchmarkLabel(args: {
  source: BenchmarkSource
  isLivePricesEnabled: () => boolean
  getCoinGeckoMetadata: ResolveBenchmarkSeriesDeps['getCoinGeckoMetadata']
}): Promise<string> {
  if (args.source.label) return args.source.label
  if (!args.isLivePricesEnabled()) return args.source.coinId

  try {
    const meta = await args.getCoinGeckoMetadata(args.source.coinId)
    return meta?.symbol ?? args.source.coinId
  } catch {
    return args.source.coinId
  }
}

function resolution(args: {
  id: string
  label: string
  points: Array<BenchmarkPoint>
  source: PriceSource
  freshness: 'fresh' | 'stale' | 'synthetic'
  usedFallbacks?: Array<PriceSource>
  refreshed?: boolean
}): BenchmarkSeriesResolution {
  return {
    series: {
      id: args.id,
      label: args.label,
      points: args.points,
    },
    source: args.source,
    freshness: args.freshness,
    metadata: {
      usedFallbacks: args.usedFallbacks ?? [],
      refreshed: args.refreshed ?? false,
    },
  }
}

function allowedBenchmarkSources(args: {
  benchmarkId: string
  interval: 'day' | 'hour'
}): Array<string> | undefined {
  if (args.benchmarkId === 'sp500' && args.interval === 'day') {
    return SP500_DAILY_ALLOWED_SOURCES
  }
  return undefined
}

export function createResolveBenchmarkSeries(
  deps: ResolveBenchmarkSeriesDeps,
): ResolveBenchmarkSeriesFn {
  return async (args) => {
    const benchmarkId = normalizeBenchmarkId(args.benchmarkId)
    const source = resolveBenchmarkSource(benchmarkId)
    const interval = args.interval ?? 'day'
    const days = Math.max(1, Math.trunc(args.days))
    const sourceFilter = allowedBenchmarkSources({ benchmarkId, interval })

    const label = await resolveBenchmarkLabel({
      source,
      getCoinGeckoMetadata: deps.getCoinGeckoMetadata,
      isLivePricesEnabled: deps.isLivePricesEnabled,
    })

    if (!deps.isLivePricesEnabled()) {
      const base =
        source.syntheticBase ?? (source.coinId === 'bitcoin' ? 40_000 : 1_000)
      const amplitude = source.syntheticAmplitude ?? 100
      return resolution({
        id: benchmarkId,
        label,
        points: syntheticSeries({
          id: source.coinId,
          days,
          interval,
          base,
          amplitude,
        }),
        source: 'synthetic',
        freshness: 'synthetic',
      })
    }

    // `days` is a wall-clock day span regardless of sampling interval.
    const since = new Date(Date.now() - days * DAY_MS)

    let dbPoints: Array<BenchmarkPoint> = []
    try {
      dbPoints = bucketClosePoints(
        await deps.readBenchmarkPricePoints({
          benchmarkId,
          interval,
          since,
          ...(sourceFilter ? { allowedSources: sourceFilter } : {}),
        }),
        interval,
      )
    } catch {
      dbPoints = []
    }

    if (dbPoints.length > 0 && !isSeriesStale(dbPoints, interval)) {
      return resolution({
        id: benchmarkId,
        label,
        points: dbPoints,
        source: 'appdb',
        freshness: 'fresh',
      })
    }

    const refreshDays = resolveRefreshDays({
      interval,
      requestedDays: days,
      points: dbPoints,
    })

    const usedFallbacks: Array<PriceSource> = []
    let refreshed = false
    let upstreamSource: PriceSource = 'none'
    let upstreamPoints: Array<BenchmarkPoint> = []

    if (refreshDays > 0 && benchmarkId === 'sp500' && interval === 'day') {
      try {
        const raw = await deps.stooqDaily({ symbol: '^spx' })
        const stooqPoints = bucketClosePoints(
          raw.map((bar) => ({ t: bar.t, valueUsd: bar.close })),
          interval,
        )
        upstreamPoints = filterPointsToRecentDays(stooqPoints, days)
        if (upstreamPoints.length > 0) {
          upstreamSource = 'stooq'
          usedFallbacks.push('stooq')
          refreshed = true
          try {
            await deps.upsertBenchmarkPricePoints({
              benchmarkId,
              interval,
              source: 'stooq',
              points: upstreamPoints,
            })
          } catch {
            // Best effort persistence.
          }
        }
      } catch {
        // Best effort refresh only. Use existing Stooq/manual history when present.
      }
    }

    if (
      refreshDays > 0 &&
      upstreamPoints.length === 0 &&
      !(benchmarkId === 'sp500' && interval === 'day')
    ) {
      const cooldownKey = coinGeckoCooldownKey({
        scope: 'benchmark',
        id: source.coinId,
        interval,
      })

      if (!deps.cooldownStore.isInCooldown(cooldownKey)) {
        try {
          upstreamPoints = await deps.getCoinGeckoSeries({
            coinId: source.coinId,
            days: refreshDays,
            interval,
          })
          if (upstreamPoints.length > 0) {
            upstreamSource = 'coingecko'
            usedFallbacks.push('coingecko')
            refreshed = true
          }
        } catch (err) {
          if (deps.isCoinGeckoRateLimitedError(err)) {
            deps.cooldownStore.setCooldown(
              cooldownKey,
              COINGECKO_RATE_LIMIT_COOLDOWN_MS,
            )
            if (dbPoints.length > 0) {
              return resolution({
                id: benchmarkId,
                label,
                points: dbPoints,
                source: 'appdb',
                freshness: 'stale',
                usedFallbacks: ['coingecko'],
              })
            }
            throw new MarketDataError({
              code: 'RATE_LIMITED',
              message:
                err instanceof Error
                  ? err.message
                  : `CoinGecko rate limited for benchmark ${benchmarkId}`,
              details: { benchmarkId, interval, source: source.coinId },
              cause: err,
            })
          }

          if (dbPoints.length > 0) {
            return resolution({
              id: benchmarkId,
              label,
              points: dbPoints,
              source: 'appdb',
              freshness: 'stale',
              usedFallbacks: ['coingecko'],
            })
          }

          throw new MarketDataError({
            code: 'UPSTREAM_UNAVAILABLE',
            message:
              err instanceof Error
                ? err.message
                : `Failed to resolve benchmark series for ${benchmarkId}`,
            details: { benchmarkId, interval, source: source.coinId },
            cause: err,
          })
        }
      } else if (dbPoints.length > 0) {
        return resolution({
          id: benchmarkId,
          label,
          points: dbPoints,
          source: 'appdb',
          freshness: 'stale',
          usedFallbacks: ['coingecko'],
        })
      }

      if (upstreamPoints.length > 0) {
        try {
          await deps.upsertBenchmarkPricePoints({
            benchmarkId,
            interval,
            source: source.kind,
            points: upstreamPoints,
          })
        } catch {
          // Best effort persistence.
        }
      }
    }

    if (upstreamPoints.length > 0) {
      try {
        const refreshedDbPoints = bucketClosePoints(
          await deps.readBenchmarkPricePoints({
            benchmarkId,
            interval,
            since,
            ...(sourceFilter ? { allowedSources: sourceFilter } : {}),
          }),
          interval,
        )
        if (refreshedDbPoints.length > 0) {
          return resolution({
            id: benchmarkId,
            label,
            points: refreshedDbPoints,
            source: 'appdb',
            freshness: isSeriesStale(refreshedDbPoints, interval)
              ? 'stale'
              : 'fresh',
            usedFallbacks,
            refreshed,
          })
        }
      } catch {
        // Fall back to in-memory points.
      }

      return resolution({
        id: benchmarkId,
        label,
        points: upstreamPoints,
        source: upstreamSource,
        freshness: isSeriesStale(upstreamPoints, interval) ? 'stale' : 'fresh',
        usedFallbacks,
        refreshed,
      })
    }

    if (dbPoints.length > 0) {
      return resolution({
        id: benchmarkId,
        label,
        points: dbPoints,
        source: 'appdb',
        freshness: 'stale',
      })
    }

    return resolution({
      id: benchmarkId,
      label,
      points: [],
      source: 'none',
      freshness: 'stale',
    })
  }
}
