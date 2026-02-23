import { bucketClosePoints } from '../utils/seriesMath'
import type { BenchmarkPoint } from '@/shared/domain/types'
import type { SeriesInterval } from '../domain'
import {
  coinGeckoProvider,
  getCoinGeckoMetadata,
} from '@/server/services/marketDataProviders'

export async function getCoinGeckoSeries(args: {
  coinId: string
  days: number
  interval: SeriesInterval
}): Promise<Array<BenchmarkPoint>> {
  const rawPoints =
    args.interval === 'hour'
      ? await coinGeckoProvider.getHourlySeries?.({
          id: args.coinId,
          days: args.days,
        })
      : await coinGeckoProvider.getDailySeries({
          id: args.coinId,
          days: args.days,
        })

  return bucketClosePoints(rawPoints ?? [], args.interval)
}

export { getCoinGeckoMetadata }
