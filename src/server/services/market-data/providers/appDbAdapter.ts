import { bucketClosePoints } from '../utils/seriesMath'
import type { BenchmarkPoint } from '@/shared/domain/types'
import type { SeriesInterval } from '../domain'
import { appDbTokenPriceProvider } from '@/server/services/marketDataProviders'

export async function getAppDbTokenSeries(args: {
  assetId: string
  days: number
  interval: SeriesInterval
}): Promise<Array<BenchmarkPoint>> {
  const rawPoints =
    args.interval === 'hour'
      ? await appDbTokenPriceProvider.getHourlySeries?.({
          id: args.assetId,
          days: args.days,
        })
      : await appDbTokenPriceProvider.getDailySeries({
          id: args.assetId,
          days: args.days,
        })

  return bucketClosePoints(rawPoints ?? [], args.interval)
}
