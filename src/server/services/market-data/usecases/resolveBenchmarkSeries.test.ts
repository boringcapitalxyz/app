import { afterEach, describe, expect, it, vi } from 'vitest'

import { InMemoryCooldownStore } from '../state/cooldownStore'
import { createResolveBenchmarkSeries } from './resolveBenchmarkSeries'
import { DAY_MS } from '@/shared/time'

describe('resolveBenchmarkSeries', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('uses day-based lookback when interval is hour', async () => {
    const nowMs = Date.parse('2026-02-25T12:34:56.000Z')
    vi.spyOn(Date, 'now').mockReturnValue(nowMs)

    const readBenchmarkPricePoints = vi.fn().mockResolvedValue([])
    const resolveBenchmarkSeries = createResolveBenchmarkSeries({
      cooldownStore: new InMemoryCooldownStore(),
      getCoinGeckoMetadata: vi.fn().mockResolvedValue({ symbol: 'btc' }),
      getCoinGeckoSeries: vi.fn().mockResolvedValue([]),
      isCoinGeckoRateLimitedError: vi.fn().mockReturnValue(false),
      isLivePricesEnabled: () => true,
      readBenchmarkPricePoints,
      stooqDaily: vi.fn().mockResolvedValue([]),
      upsertBenchmarkPricePoints: vi.fn().mockResolvedValue(undefined),
    })

    await resolveBenchmarkSeries({
      benchmarkId: 'bitcoin',
      days: 7,
      interval: 'hour',
    })

    expect(readBenchmarkPricePoints).toHaveBeenCalledTimes(1)
    expect(readBenchmarkPricePoints).toHaveBeenCalledWith({
      benchmarkId: 'bitcoin',
      interval: 'hour',
      since: new Date(nowMs - 7 * DAY_MS),
    })
  })

  it('uses stooq/manual-only reads for sp500 daily and skips coingecko fallback', async () => {
    const nowMs = Date.parse('2026-02-25T12:34:56.000Z')
    vi.spyOn(Date, 'now').mockReturnValue(nowMs)

    const readBenchmarkPricePoints = vi
      .fn()
      .mockResolvedValue([{ t: new Date(nowMs - 2 * DAY_MS), valueUsd: 6_000 }])
    const getCoinGeckoSeries = vi
      .fn()
      .mockResolvedValue([{ t: new Date(nowMs), valueUsd: 700 }])
    const stooqDaily = vi.fn().mockRejectedValue(new Error('stooq unavailable'))

    const resolveBenchmarkSeries = createResolveBenchmarkSeries({
      cooldownStore: new InMemoryCooldownStore(),
      getCoinGeckoMetadata: vi.fn().mockResolvedValue({ symbol: 'spx' }),
      getCoinGeckoSeries,
      isCoinGeckoRateLimitedError: vi.fn().mockReturnValue(false),
      isLivePricesEnabled: () => true,
      readBenchmarkPricePoints,
      stooqDaily,
      upsertBenchmarkPricePoints: vi.fn().mockResolvedValue(undefined),
    })

    const resolved = await resolveBenchmarkSeries({
      benchmarkId: 'sp500',
      days: 7,
      interval: 'day',
    })

    expect(readBenchmarkPricePoints).toHaveBeenCalledWith({
      benchmarkId: 'sp500',
      interval: 'day',
      since: new Date(nowMs - 7 * DAY_MS),
      allowedSources: ['manual', 'stooq'],
    })
    expect(stooqDaily).toHaveBeenCalledTimes(1)
    expect(getCoinGeckoSeries).not.toHaveBeenCalled()
    expect(resolved.series.points).toEqual([
      { t: new Date('2026-02-23T00:00:00.000Z'), valueUsd: 6_000 },
    ])
  })
})
