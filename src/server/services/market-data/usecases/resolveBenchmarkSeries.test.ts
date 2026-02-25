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
})
