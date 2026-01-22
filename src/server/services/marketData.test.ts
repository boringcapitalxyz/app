import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { getBasketComparison, getBenchmarkSeries } from './marketData'
import type { Basket } from '@/shared/domain/types'
import { clearCacheForTests } from '@/server/lib/cache'

describe('marketData', () => {
  beforeEach(() => {
    process.env.LIVE_PRICES_DISABLED = '1'
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000)
    clearCacheForTests()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    delete process.env.LIVE_PRICES_DISABLED
    clearCacheForTests()
  })

  it('returns deterministic benchmark series without network', async () => {
    const s = await getBenchmarkSeries({ benchmarkId: 'sp500', days: 7 })
    expect(s.id).toBe('sp500')
    expect(s.points).toHaveLength(7)
    expect(s.points[0]?.t).toBeInstanceOf(Date)
    expect(typeof s.points[0]?.valueUsd).toBe('number')
  })

  it('computes basket series aligned to benchmarks', async () => {
    const basket: Basket = {
      id: 'btc-eth-70-30',
      name: 'BTC/ETH 70/30',
      description: 'test',
      riskTag: 'medium',
      benchmarkIds: ['bitcoin', 'sp500', 'gold'],
      components: [
        { assetId: 'nep141:btc.omft.near', weightBps: 7000 },
        { assetId: 'nep141:eth.omft.near', weightBps: 3000 },
      ],
    }

    const res = await getBasketComparison({ basket, days: 30 })
    expect(res.basket).toHaveLength(30)
    expect(res.componentSeries).toHaveLength(2)
    expect(res.benchmarks).toHaveLength(3)
    expect(res.componentSeries.every((s) => s.points.length === 30)).toBe(true)
    expect(res.benchmarks.every((s) => s.points.length === 30)).toBe(true)

    const last = res.basket[res.basket.length - 1]
    expect(last.valueUsd).toBeGreaterThan(28_200)
    expect(last.valueUsd).toBeLessThan(28_400)
  })
})
