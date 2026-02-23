import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Bucket } from '@/shared/domain/types'
import { DAY_MS } from '@/shared/time'
import { HTTPError } from '@/server/lib/http'
import { clearCacheForTests } from '@/server/lib/cache'

const NOW_MS = Date.UTC(2026, 1, 20, 0, 0, 0)
const BTC_ASSET_ID = 'nep141:btc.omft.near'

const {
  coinGeckoDailySeriesMock,
  dbDataDailySeriesMock,
  appDbDailySeriesMock,
} = vi.hoisted(() => ({
  coinGeckoDailySeriesMock: vi.fn(),
  dbDataDailySeriesMock: vi.fn(),
  appDbDailySeriesMock: vi.fn(),
}))

vi.mock('@/server/services/marketDataProviders', () => ({
  coinGeckoProvider: {
    kind: 'coingecko',
    getDailySeries: coinGeckoDailySeriesMock,
    getHourlySeries: vi.fn(),
  },
  appDbTokenPriceProvider: {
    kind: 'appdb',
    getDailySeries: appDbDailySeriesMock,
    getHourlySeries: vi.fn(),
  },
  dbDataTokenPriceProvider: {
    kind: 'dbdata',
    getDailySeries: dbDataDailySeriesMock,
    getHourlySeries: vi.fn(),
  },
  getCoinGeckoMetadata: vi.fn(),
}))

function makeDailySeries(days: number): Array<{ t: Date; valueUsd: number }> {
  const start = NOW_MS - (days - 1) * DAY_MS
  const out: Array<{ t: Date; valueUsd: number }> = []

  for (let i = 0; i < days; i++) {
    out.push({
      t: new Date(start + i * DAY_MS),
      valueUsd: 40_000 + i,
    })
  }

  return out
}

describe('marketData (DB_DATA fallback)', () => {
  beforeEach(() => {
    delete process.env.LIVE_PRICES_DISABLED
    clearCacheForTests()
    vi.spyOn(Date, 'now').mockReturnValue(NOW_MS)

    coinGeckoDailySeriesMock.mockReset()
    dbDataDailySeriesMock.mockReset()
    appDbDailySeriesMock.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    clearCacheForTests()
  })

  it('uses DB_DATA provider when CoinGecko returns 429', async () => {
    coinGeckoDailySeriesMock.mockRejectedValue(
      new HTTPError({
        message: 'HTTP 429 Too Many Requests for https://api.coingecko.com',
        status: 429,
        statusText: 'Too Many Requests',
        url: 'https://api.coingecko.com/api/v3/coins/bitcoin/market_chart',
      }),
    )
    dbDataDailySeriesMock.mockResolvedValue(makeDailySeries(7))
    appDbDailySeriesMock.mockResolvedValue([])

    const { getBucketSeries } = await import('./marketData')

    const bucket: Bucket = {
      id: 'btc-only',
      name: 'BTC only',
      description: '',
      riskTag: 'custom',
      benchmarkIds: ['bitcoin'],
      components: [{ assetId: BTC_ASSET_ID, weightBps: 10_000 }],
    }

    const series = await getBucketSeries({ bucket, days: 7 })

    expect(coinGeckoDailySeriesMock).toHaveBeenCalledWith({
      id: 'bitcoin',
      days: 7,
    })
    expect(dbDataDailySeriesMock).toHaveBeenCalledWith({
      id: BTC_ASSET_ID,
      days: 7,
    })
    expect(appDbDailySeriesMock).not.toHaveBeenCalled()
    expect(series).toHaveLength(7)
    expect(series[0]?.valueUsd).toBeCloseTo(1, 12)
  })
})
