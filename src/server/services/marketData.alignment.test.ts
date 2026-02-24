import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Bucket } from '@/shared/domain/types'
import { clearCacheForTests } from '@/server/lib/cache'

const DAY_MS = 24 * 60 * 60 * 1000

const { getDailySeriesMock } = vi.hoisted(() => ({
  getDailySeriesMock: vi.fn(),
}))

function makeDailySeries(args: {
  days: number
  base: number
}): Array<{ t: Date; valueUsd: number }> {
  const now = Date.now()
  const endAligned = Math.floor(now / DAY_MS) * DAY_MS
  const out: Array<{ t: Date; valueUsd: number }> = []
  for (let i = args.days - 1; i >= 0; i--) {
    out.push({
      t: new Date(endAligned - i * DAY_MS),
      valueUsd: args.base + i,
    })
  }
  return out
}

function makeSparseTailPoint(
  base: number,
): Array<{ t: Date; valueUsd: number }> {
  const now = Date.now()
  const endAligned = Math.floor(now / DAY_MS) * DAY_MS
  return [{ t: new Date(endAligned), valueUsd: base }]
}

vi.mock('@/server/utils/oneclick', () => ({
  isOneClickConfigured: () => false,
}))

vi.mock('@/server/services/marketDataProviders', () => ({
  coinGeckoProvider: {
    kind: 'coingecko',
    getDailySeries(args: { id: string; days: number }) {
      return getDailySeriesMock(args)
    },
    getHourlySeries: vi.fn(),
  },
  appDbTokenPriceProvider: {
    kind: 'appdb',
    getDailySeries: vi.fn(() => []),
    getHourlySeries: vi.fn(() => []),
  },
  dbDataTokenPriceProvider: {
    kind: 'dbdata',
    getDailySeries: vi.fn(() => []),
    getHourlySeries: vi.fn(() => []),
  },
  getCoinGeckoMetadata: vi.fn(() => undefined),
}))

describe('marketData alignment', () => {
  beforeEach(() => {
    delete process.env.LIVE_PRICES_DISABLED
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000)
    clearCacheForTests()
    getDailySeriesMock.mockImplementation(
      (args: { id: string; days: number }) => {
        if (args.id === 'tether-gold') {
          return makeSparseTailPoint(2_000)
        }
        return makeDailySeries({ days: args.days, base: 100 })
      },
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
    clearCacheForTests()
  })

  it('does not collapse bucket/component series to sparse benchmark timestamps', async () => {
    const { getBucketComparison } = await import('./marketData')

    const bucket: Bucket = {
      id: 'btc',
      name: 'BTC bucket',
      description: '',
      riskTag: 'custom',
      benchmarkIds: ['bitcoin', 'gold'],
      components: [{ assetId: 'nep141:btc.omft.near', weightBps: 10_000 }],
    }

    const res = await getBucketComparison({ bucket, days: 4, interval: 'day' })

    expect(res.bucket.length).toBeGreaterThanOrEqual(4)
    expect(res.componentSeries[0]?.points.length ?? 0).toBeGreaterThanOrEqual(4)

    const bitcoin = res.benchmarks.find((series) => series.id === 'bitcoin')
    const gold = res.benchmarks.find((series) => series.id === 'gold')
    expect(bitcoin).toBeDefined()
    expect(gold).toBeDefined()
  })
})
