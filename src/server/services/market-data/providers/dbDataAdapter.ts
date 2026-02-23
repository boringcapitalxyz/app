import { bucketClosePoints } from '../utils/seriesMath'
import type { BenchmarkPoint } from '@/shared/domain/types'
import type { SeriesInterval } from '../domain'
import { dbDataTokenPriceProvider } from '@/server/services/marketDataProviders'

export async function getDbDataTokenSeries(args: {
  assetId: string
  days: number
  interval: SeriesInterval
}): Promise<Array<BenchmarkPoint>> {
  const rawPoints =
    args.interval === 'hour'
      ? await dbDataTokenPriceProvider.getHourlySeries?.({
          id: args.assetId,
          days: args.days,
        })
      : await dbDataTokenPriceProvider.getDailySeries({
          id: args.assetId,
          days: args.days,
        })

  return bucketClosePoints(rawPoints ?? [], args.interval)
}
