import type { BenchmarkPoint, BenchmarkSeries } from '@/shared/domain/types'

export type SeriesInterval = 'day' | 'hour'

export type PriceSource =
  | 'appdb'
  | 'coingecko'
  | 'dbdata'
  | 'stooq'
  | 'oneclick_synthetic'
  | 'synthetic'
  | 'none'

export type SeriesFreshness = 'fresh' | 'stale' | 'synthetic'

export type SeriesResolutionMetadata = {
  usedFallbacks: Array<PriceSource>
  refreshed: boolean
}

export type SeriesResolutionResult = {
  points: Array<BenchmarkPoint>
  source: PriceSource
  freshness: SeriesFreshness
  metadata: SeriesResolutionMetadata
}

export type BenchmarkSeriesResolution = {
  series: BenchmarkSeries
  source: PriceSource
  freshness: SeriesFreshness
  metadata: SeriesResolutionMetadata
}
