import { createMarketDataService } from './market-data/service'

export {
  isMarketDataError,
  MarketDataError,
  type MarketDataErrorCode,
} from './market-data/errors'
export type {
  BenchmarkSeriesResolution,
  PriceSource,
  SeriesFreshness,
  SeriesInterval,
  SeriesResolutionResult,
} from './market-data/domain'
export { createMarketDataService }

const defaultMarketDataService = createMarketDataService()

export const getBenchmarkSeries = defaultMarketDataService.getBenchmarkSeries
export const getPortfolioBenchmarks =
  defaultMarketDataService.getPortfolioBenchmarks
export const getBucketSeries = defaultMarketDataService.getBucketSeries
export const getBucketComparison = defaultMarketDataService.getBucketComparison

export function clearMarketDataRateLimitStateForTests(): void {
  defaultMarketDataService.clearRateLimitStateForTests()
}
