import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Basket } from '@/shared/domain/types'
import { clearCacheForTests } from '@/server/lib/cache'

const PENGU_ASSET_ID =
  'nep141:sol-0xaad74c68eecfc9f8c5bdcea614f6167048c795ef.omdep.near'

const { getOneClickTokenListMock } = vi.hoisted(() => ({
  getOneClickTokenListMock: vi.fn(),
}))

vi.mock('@/server/utils/oneclick', () => ({
  isOneClickConfigured: () => true,
}))

vi.mock('@/server/services/oneclickTokens', () => ({
  getOneClickTokenList: getOneClickTokenListMock,
}))

vi.mock('@/server/db/pikespeak', () => ({
  isPikespeakDbConfigured: () => false,
}))

vi.mock('@/server/services/marketDataProviders', () => {
  const DAY_MS = 24 * 60 * 60 * 1000
  const HOUR_MS = 60 * 60 * 1000

  function makeSeries(
    steps: number,
    stepMs: number,
    base: number,
  ): Array<{ t: Date; valueUsd: number }> {
    const now = Date.now()
    const endAligned = Math.floor(now / stepMs) * stepMs
    const out: Array<{ t: Date; valueUsd: number }> = []
    for (let i = steps - 1; i >= 0; i--) {
      out.push({ t: new Date(endAligned - i * stepMs), valueUsd: base })
    }
    return out
  }

  return {
    coinGeckoProvider: {
      kind: 'coingecko',
      getDailySeries(args: { id: string; days: number }) {
        return makeSeries(args.days, DAY_MS, 100)
      },
      getHourlySeries(args: { id: string; days: number }) {
        return makeSeries(args.days * 24, HOUR_MS, 100)
      },
    },
    pikespeakProvider: {
      kind: 'pikespeak',
      getDailySeries() {
        return []
      },
      getHourlySeries() {
        return []
      },
    },
    getCoinGeckoMetadata() {
      return undefined
    },
  }
})

describe('marketData (1Click fallback)', () => {
  beforeEach(() => {
    delete process.env.LIVE_PRICES_DISABLED
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000)
    clearCacheForTests()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    clearCacheForTests()
  })

  it('uses a flat 1Click price series when no historical series is available', async () => {
    getOneClickTokenListMock.mockResolvedValue([
      {
        assetId: PENGU_ASSET_ID,
        decimals: 18,
        blockchain: 'sol',
        symbol: 'PENGU',
        price: 0.123,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
    ])

    const { getBasketComparison } = await import('./marketData')

    const basket: Basket = {
      id: 'pengu',
      name: 'PENGU bucket',
      description: '',
      riskTag: 'custom',
      benchmarkIds: ['bitcoin'],
      components: [{ assetId: PENGU_ASSET_ID, weightBps: 10_000 }],
    }

    const res = await getBasketComparison({ basket, days: 7, interval: 'day' })

    expect(res.componentSeries).toHaveLength(1)
    expect(res.componentSeries[0]?.points).toHaveLength(7)
    expect(res.basket).toHaveLength(7)
    expect(res.basket[0]?.valueUsd).toBeCloseTo(1, 12)
  })

  it('still errors when no CoinGecko mapping exists and the 1Click price is invalid', async () => {
    getOneClickTokenListMock.mockResolvedValue([
      {
        assetId: PENGU_ASSET_ID,
        decimals: 18,
        blockchain: 'sol',
        symbol: 'PENGU',
        price: 0,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
    ])

    const { getBasketComparison } = await import('./marketData')

    const basket: Basket = {
      id: 'pengu',
      name: 'PENGU bucket',
      description: '',
      riskTag: 'custom',
      benchmarkIds: ['bitcoin'],
      components: [{ assetId: PENGU_ASSET_ID, weightBps: 10_000 }],
    }

    await expect(
      getBasketComparison({ basket, days: 7, interval: 'day' }),
    ).rejects.toThrow(`No CoinGecko mapping for assetId: ${PENGU_ASSET_ID}`)
  })
})
