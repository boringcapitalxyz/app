import type {
  BenchmarkPoint,
  BenchmarkSeries,
  Bucket,
  BucketComponentSeries,
} from '@/shared/domain/types'

import type {
  BenchmarkSeriesResolution,
  SeriesInterval,
  SeriesResolutionResult,
} from './domain'
import type { CooldownStore } from './state/cooldownStore'

export type CoinGeckoMetadata =
  | {
      symbol: string
    }
  | undefined

export type ResolveBenchmarkSeriesFn = (args: {
  benchmarkId: string
  days: number
  interval?: SeriesInterval
}) => Promise<BenchmarkSeriesResolution>

export type ResolveComponentSeriesFn = (args: {
  assetId: string
  days: number
  interval: SeriesInterval
  useDbFallback: boolean
}) => Promise<SeriesResolutionResult>

export type ResolveBenchmarkSeriesDeps = {
  cooldownStore: CooldownStore
  getCoinGeckoMetadata: (coinId: string) => Promise<CoinGeckoMetadata>
  getCoinGeckoSeries: (args: {
    coinId: string
    days: number
    interval: SeriesInterval
  }) => Promise<Array<BenchmarkPoint>>
  isCoinGeckoRateLimitedError: (err: unknown) => boolean
  isLivePricesEnabled: () => boolean
  readBenchmarkPricePoints: (args: {
    benchmarkId: string
    interval: SeriesInterval
    since: Date
    allowedSources?: Array<string>
  }) => Promise<Array<BenchmarkPoint>>
  stooqDaily: (args: {
    symbol: string
  }) => Promise<Array<{ t: Date; close: number }>>
  upsertBenchmarkPricePoints: (args: {
    benchmarkId: string
    interval: SeriesInterval
    source: string
    points: Array<BenchmarkPoint>
  }) => Promise<void>
}

export type ResolveComponentSeriesDeps = {
  cooldownStore: CooldownStore
  getAppDbTokenSeries: (args: {
    assetId: string
    days: number
    interval: SeriesInterval
  }) => Promise<Array<BenchmarkPoint>>
  getCoinGeckoIdForAssetIdFromRegistry: (
    assetId: string,
  ) => Promise<string | undefined>
  getCoinGeckoIdForAssetId: (assetId: string) => string | undefined
  getCoinGeckoSeries: (args: {
    coinId: string
    days: number
    interval: SeriesInterval
  }) => Promise<Array<BenchmarkPoint>>
  getDbDataTokenSeries: (args: {
    assetId: string
    days: number
    interval: SeriesInterval
  }) => Promise<Array<BenchmarkPoint>>
  getOneClickTokenPrice: (assetId: string) => Promise<number | undefined>
  isCoinGeckoRateLimitedError: (err: unknown) => boolean
  isLivePricesEnabled: () => boolean
  resolveBenchmarkSeries: ResolveBenchmarkSeriesFn
  upsertIntentTokenPricePoints: (args: {
    tokenId: string
    interval: '1d' | '1h'
    source: 'coingecko' | 'oneclick' | 'manual'
    points: Array<BenchmarkPoint>
  }) => Promise<void>
}

export type ComputeBucketSeriesDeps = {
  getOrSetCache: <T>(args: {
    key: string
    ttlMs: number
    factory: () => Promise<T>
  }) => Promise<T>
  isLivePricesEnabled: () => boolean
  resolveComponentSeries: ResolveComponentSeriesFn
}

export type ComputeBucketComparisonDeps = {
  isLivePricesEnabled: () => boolean
  resolveBenchmarkSeries: ResolveBenchmarkSeriesFn
  resolveComponentSeries: ResolveComponentSeriesFn
  getMarkPriceSnapshotByAssetId: (args: {
    assetIds: Array<string>
    includeChange?: boolean
  }) => Promise<{
    asOf: Date
    pricesByAssetId: Partial<
      Record<
        string,
        {
          priceUsd: number
        }
      >
    >
  }>
}

export type BucketComparisonResult = {
  bucket: Array<BenchmarkPoint>
  componentSeries: Array<BucketComponentSeries>
  benchmarks: Array<BenchmarkSeries>
  days: number
  interval: SeriesInterval
  asOf?: Date
}

export type MarketDataService = {
  getBenchmarkSeries: (args: {
    benchmarkId: string
    days: number
    interval?: SeriesInterval
  }) => Promise<BenchmarkSeries>
  getPortfolioBenchmarks: (args?: {
    days?: number
    interval?: SeriesInterval
  }) => Promise<{
    btc: Array<BenchmarkPoint>
    sp500: Array<BenchmarkPoint>
    gold: Array<BenchmarkPoint>
  }>
  getBucketSeries: (args: {
    bucket: Bucket
    days: number
  }) => Promise<Array<BenchmarkPoint>>
  getBucketComparison: (args: {
    bucket: Bucket
    days?: number
    interval?: SeriesInterval
  }) => Promise<BucketComparisonResult>
  clearRateLimitStateForTests: () => void
}
