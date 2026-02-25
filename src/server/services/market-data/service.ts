import nodeProcess from 'node:process'

import { getAppDbTokenSeries } from './providers/appDbAdapter'
import {
  getCoinGeckoMetadata,
  getCoinGeckoSeries,
} from './providers/coinGeckoAdapter'
import { getDbDataTokenSeries } from './providers/dbDataAdapter'
import { getOneClickTokenPrice } from './providers/oneClickAdapter'
import { InMemoryCooldownStore } from './state/cooldownStore'
import { createComputeBucketComparison } from './usecases/computeBucketComparison'
import { createComputeBucketSeries } from './usecases/computeBucketSeries'
import { createResolveBenchmarkSeries } from './usecases/resolveBenchmarkSeries'
import { createResolveComponentSeries } from './usecases/resolveComponentSeries'
import type { CooldownStore } from './state/cooldownStore'
import type { MarketDataService } from './contracts'
import type { SeriesInterval } from './domain'

import type { BenchmarkSeries, Benchmarks } from '@/shared/domain/types'
import { isCoinGeckoRateLimitedError } from '@/server/integrations/coingecko'
import { stooqDaily } from '@/server/integrations/stooq'
import { getOrSetCache } from '@/server/lib/cache'
import { getMockBenchmarks } from '@/server/mocks/portfolio'
import { getCoinGeckoIdForAssetId } from '@/server/services/assetIdToCoingecko'
import {
  readBenchmarkPricePoints,
  upsertBenchmarkPricePoints,
} from '@/server/services/benchmarkPricePoints'
import { upsertIntentTokenPricePoints } from '@/server/services/intentsPrices'
import { getMarkPriceSnapshotByAssetId } from '@/server/services/priceSnapshot'
import { getV2TokenRegistryRow } from '@/server/services/tokenRegistry'

const COINGECKO_ID_REGISTRY_CACHE_TTL_MS = 60_000

async function getCoinGeckoIdForAssetIdFromRegistry(
  assetId: string,
): Promise<string | undefined> {
  const normalized = assetId.trim()
  if (!normalized) return undefined

  const coingeckoId = await getOrSetCache<string | null>({
    key: `md:coingecko-id:registry:${normalized}`,
    ttlMs: COINGECKO_ID_REGISTRY_CACHE_TTL_MS,
    factory: async () => {
      try {
        const row = await getV2TokenRegistryRow(normalized)
        const id = row?.coingecko_id?.trim()
        return id ? id : null
      } catch {
        return null
      }
    },
  })

  return coingeckoId ?? undefined
}

function isLivePricesEnabledDefault(): boolean {
  // In some SSR/dev bundlers, `process.env` can be shimmed. Use node runtime env.
  const disabled = nodeProcess.env.LIVE_PRICES_DISABLED
  if (!disabled) return true

  return (
    disabled === '0' ||
    disabled.toLowerCase() === 'false' ||
    disabled.toLowerCase() === 'no'
  )
}

export type CreateMarketDataServiceOptions = {
  cooldownStore?: CooldownStore
  isLivePricesEnabled?: () => boolean
}

export function createMarketDataService(
  options?: CreateMarketDataServiceOptions,
): MarketDataService {
  const cooldownStore = options?.cooldownStore ?? new InMemoryCooldownStore()
  const isLivePricesEnabled =
    options?.isLivePricesEnabled ?? isLivePricesEnabledDefault

  const resolveBenchmarkSeries = createResolveBenchmarkSeries({
    cooldownStore,
    getCoinGeckoMetadata,
    getCoinGeckoSeries,
    isCoinGeckoRateLimitedError,
    isLivePricesEnabled,
    readBenchmarkPricePoints,
    stooqDaily,
    upsertBenchmarkPricePoints,
  })

  const resolveComponentSeries = createResolveComponentSeries({
    cooldownStore,
    getAppDbTokenSeries,
    getCoinGeckoIdForAssetIdFromRegistry,
    getCoinGeckoIdForAssetId,
    getCoinGeckoSeries,
    getDbDataTokenSeries,
    getOneClickTokenPrice,
    isCoinGeckoRateLimitedError,
    isLivePricesEnabled,
    resolveBenchmarkSeries,
    upsertIntentTokenPricePoints,
  })

  const computeBucketSeries = createComputeBucketSeries({
    getOrSetCache,
    isLivePricesEnabled,
    resolveComponentSeries,
  })

  const computeBucketComparison = createComputeBucketComparison({
    isLivePricesEnabled,
    getMarkPriceSnapshotByAssetId,
    resolveBenchmarkSeries,
    resolveComponentSeries,
  })

  async function getBenchmarkSeries(args: {
    benchmarkId: string
    days: number
    interval?: SeriesInterval
  }): Promise<BenchmarkSeries> {
    const resolved = await resolveBenchmarkSeries(args)
    return resolved.series
  }

  async function getPortfolioBenchmarks(args?: {
    days?: number
    interval?: SeriesInterval
  }): Promise<Benchmarks> {
    const days = Math.max(1, Math.min(365, Math.trunc(args?.days ?? 365)))
    const interval = args?.interval === 'hour' ? 'hour' : 'day'

    const [btc, sp500, gold] = await Promise.allSettled([
      getBenchmarkSeries({ benchmarkId: 'bitcoin', days, interval }),
      getBenchmarkSeries({ benchmarkId: 'sp500', days, interval }),
      getBenchmarkSeries({ benchmarkId: 'gold', days, interval }),
    ])

    const mock = getMockBenchmarks(days)

    return {
      btc: btc.status === 'fulfilled' ? btc.value.points : mock.btc,
      sp500: sp500.status === 'fulfilled' ? sp500.value.points : mock.sp500,
      gold: gold.status === 'fulfilled' ? gold.value.points : mock.gold,
    }
  }

  return {
    getBenchmarkSeries,
    getPortfolioBenchmarks,
    getBucketSeries: computeBucketSeries,
    getBucketComparison: computeBucketComparison,
    clearRateLimitStateForTests: () => {
      cooldownStore.clear()
    },
  }
}
