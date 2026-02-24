import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { getBenchmarkSeries, getBucketComparison } from './marketData'
import type { Bucket } from '@/shared/domain/types'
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

  it('computes bucket series aligned to benchmarks', async () => {
    const bucket: Bucket = {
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

    const res = await getBucketComparison({ bucket, days: 30 })
    expect(res.bucket.length).toBeGreaterThanOrEqual(30)
    expect(res.componentSeries).toHaveLength(2)
    expect(res.benchmarks).toHaveLength(3)
    expect(res.componentSeries.every((s) => s.points.length >= 30)).toBe(true)
    expect(res.benchmarks.every((s) => s.points.length > 0)).toBe(true)

    const first = res.bucket[0]
    expect(first.valueUsd).toBeCloseTo(1, 12)

    const totalWeightBps = bucket.components.reduce(
      (sum, c) => sum + c.weightBps,
      0,
    )
    const weightById = new Map(
      bucket.components.map((c) => [c.assetId, c.weightBps] as const),
    )

    const expectedLast = res.componentSeries.reduce((sum, s) => {
      const w = weightById.get(s.assetId) ?? 0
      const base = s.points[0]?.valueUsd
      const last = s.points[s.points.length - 1]?.valueUsd
      if (!Number.isFinite(base) || base <= 0) return sum
      if (!Number.isFinite(last)) return sum
      return sum + (last / base) * (w / totalWeightBps)
    }, 0)

    const actualLast = res.bucket[res.bucket.length - 1]?.valueUsd
    expect(actualLast).toBeCloseTo(expectedLast, 12)
  })
})
