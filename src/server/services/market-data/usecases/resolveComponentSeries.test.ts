import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { InMemoryCooldownStore } from '../state/cooldownStore'
import { createResolveComponentSeries } from './resolveComponentSeries'
import type { ResolveComponentSeriesDeps } from '../contracts'
import type { BenchmarkPoint } from '@/shared/domain/types'
import { DAY_MS } from '@/shared/time'

const NOW_MS = Date.parse('2026-02-25T00:00:00.000Z')

function makeDailySeries(days: number): Array<BenchmarkPoint> {
  const out: Array<BenchmarkPoint> = []
  const start = NOW_MS - (days - 1) * DAY_MS
  for (let i = 0; i < days; i++) {
    out.push({
      t: new Date(start + i * DAY_MS),
      valueUsd: 100 + i,
    })
  }
  return out
}

function createDeps(
  overrides: Partial<ResolveComponentSeriesDeps> = {},
): ResolveComponentSeriesDeps {
  const deps: ResolveComponentSeriesDeps = {
    cooldownStore: new InMemoryCooldownStore(),
    getAppDbTokenSeries: vi.fn().mockResolvedValue([]),
    getCoinGeckoIdForAssetIdFromRegistry: vi.fn().mockResolvedValue(undefined),
    getCoinGeckoIdForAssetId: vi.fn().mockReturnValue(undefined),
    getCoinGeckoSeries: vi.fn().mockResolvedValue([]),
    getDbDataTokenSeries: vi.fn().mockResolvedValue([]),
    getOneClickTokenPrice: vi.fn().mockResolvedValue(undefined),
    isCoinGeckoRateLimitedError: vi.fn().mockReturnValue(false),
    isLivePricesEnabled: () => true,
    resolveBenchmarkSeries: vi.fn().mockResolvedValue({
      series: { id: 'bitcoin', label: 'BTC', points: [] },
      source: 'none',
      freshness: 'synthetic',
      metadata: { usedFallbacks: [], refreshed: false },
    }),
    upsertIntentTokenPricePoints: vi.fn().mockResolvedValue(undefined),
  }

  return { ...deps, ...overrides }
}

describe('resolveComponentSeries', () => {
  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW_MS)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('backfills full requested range when DB series lacks left-edge coverage', async () => {
    const shortSeries = makeDailySeries(7)
    const fullSeries = makeDailySeries(30)
    const getAppDbTokenSeries = vi
      .fn()
      .mockResolvedValueOnce(shortSeries)
      .mockResolvedValueOnce(fullSeries)
    const getCoinGeckoSeries = vi.fn().mockResolvedValue(fullSeries)
    const upsertIntentTokenPricePoints = vi.fn().mockResolvedValue(undefined)

    const resolveComponentSeries = createResolveComponentSeries(
      createDeps({
        getAppDbTokenSeries,
        getCoinGeckoIdForAssetIdFromRegistry: vi
          .fn()
          .mockResolvedValue('binancecoin'),
        getCoinGeckoSeries,
        upsertIntentTokenPricePoints,
      }),
    )

    const res = await resolveComponentSeries({
      assetId: 'token-a',
      days: 30,
      interval: 'day',
      useDbFallback: true,
    })

    expect(getCoinGeckoSeries).toHaveBeenCalledTimes(1)
    expect(getCoinGeckoSeries).toHaveBeenCalledWith({
      coinId: 'binancecoin',
      days: 30,
      interval: 'day',
    })
    expect(upsertIntentTokenPricePoints).toHaveBeenCalledTimes(1)
    expect(getAppDbTokenSeries).toHaveBeenCalledTimes(2)
    expect(res.source).toBe('appdb')
    expect(res.points).toEqual(fullSeries)
    expect(res.metadata.usedFallbacks).toEqual(['coingecko'])
    expect(res.metadata.refreshed).toBe(true)
  })

  it('does not fetch CoinGecko when DB already covers the full window', async () => {
    const fullSeries = makeDailySeries(30)
    const getAppDbTokenSeries = vi.fn().mockResolvedValue(fullSeries)
    const getCoinGeckoSeries = vi.fn().mockResolvedValue(makeDailySeries(30))

    const resolveComponentSeries = createResolveComponentSeries(
      createDeps({
        getAppDbTokenSeries,
        getCoinGeckoIdForAssetIdFromRegistry: vi
          .fn()
          .mockResolvedValue('bitcoin'),
        getCoinGeckoSeries,
      }),
    )

    const res = await resolveComponentSeries({
      assetId: 'token-b',
      days: 30,
      interval: 'day',
      useDbFallback: true,
    })

    expect(getAppDbTokenSeries).toHaveBeenCalledTimes(1)
    expect(getCoinGeckoSeries).not.toHaveBeenCalled()
    expect(res.source).toBe('appdb')
    expect(res.points).toEqual(fullSeries)
    expect(res.metadata.usedFallbacks).toEqual([])
    expect(res.metadata.refreshed).toBe(false)
  })

  it('prefers registry CoinGecko ID over static asset mapping', async () => {
    const getCoinGeckoSeries = vi.fn().mockResolvedValue(makeDailySeries(7))

    const resolveComponentSeries = createResolveComponentSeries(
      createDeps({
        getCoinGeckoIdForAssetIdFromRegistry: vi.fn().mockResolvedValue('okb'),
        getCoinGeckoIdForAssetId: vi.fn().mockReturnValue('arbitrum'),
        getCoinGeckoSeries,
      }),
    )

    const res = await resolveComponentSeries({
      assetId: 'token-c',
      days: 7,
      interval: 'day',
      useDbFallback: false,
    })

    expect(getCoinGeckoSeries).toHaveBeenCalledTimes(1)
    expect(getCoinGeckoSeries).toHaveBeenCalledWith({
      coinId: 'okb',
      days: 7,
      interval: 'day',
    })
    expect(res.source).toBe('coingecko')
    expect(res.points).toHaveLength(7)
  })
})
