import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { BenchmarkPoint } from '@/shared/domain/types'
import { formatUtcYMD } from '@/shared/format'
import { DAY_MS, HOUR_MS } from '@/shared/time'
import { clearCacheForTests } from '@/server/lib/cache'

const NOW_MS = Date.UTC(2026, 1, 20, 0, 0, 0)

const {
  stooqDailyMock,
  coinGeckoDailySeriesMock,
  coinGeckoHourlySeriesMock,
  getCoinGeckoMetadataMock,
  readBenchmarkPricePointsMock,
  upsertBenchmarkPricePointsMock,
} = vi.hoisted(() => ({
  stooqDailyMock: vi.fn(),
  coinGeckoDailySeriesMock: vi.fn(),
  coinGeckoHourlySeriesMock: vi.fn(),
  getCoinGeckoMetadataMock: vi.fn(),
  readBenchmarkPricePointsMock: vi.fn(),
  upsertBenchmarkPricePointsMock: vi.fn(),
}))

vi.mock('@/server/integrations/stooq', () => ({
  stooqDaily: stooqDailyMock,
}))

vi.mock('@/server/services/marketDataProviders', () => ({
  coinGeckoProvider: {
    kind: 'coingecko',
    getDailySeries: coinGeckoDailySeriesMock,
    getHourlySeries: coinGeckoHourlySeriesMock,
  },
  appDbTokenPriceProvider: {
    kind: 'appdb',
    getDailySeries: vi.fn(),
    getHourlySeries: vi.fn(),
  },
  dbDataTokenPriceProvider: {
    kind: 'dbdata',
    getDailySeries: vi.fn(),
    getHourlySeries: vi.fn(),
  },
  getCoinGeckoMetadata: getCoinGeckoMetadataMock,
}))

vi.mock('@/server/services/benchmarkPricePoints', () => ({
  readBenchmarkPricePoints: readBenchmarkPricePointsMock,
  upsertBenchmarkPricePoints: upsertBenchmarkPricePointsMock,
}))

function makeDailyPoints(args: {
  totalDays: number
  endMs: number
  startValue?: number
}): Array<BenchmarkPoint> {
  const start = args.endMs - (args.totalDays - 1) * DAY_MS
  const base = args.startValue ?? 5_000
  const out: Array<BenchmarkPoint> = []

  for (let i = 0; i < args.totalDays; i++) {
    out.push({ t: new Date(start + i * DAY_MS), valueUsd: base + i })
  }
  return out
}

function makeHourlyPoints(args: {
  totalHours: number
  endMs: number
  startValue?: number
}): Array<BenchmarkPoint> {
  const start = args.endMs - (args.totalHours - 1) * HOUR_MS
  const base = args.startValue ?? 5_000
  const out: Array<BenchmarkPoint> = []

  for (let i = 0; i < args.totalHours; i++) {
    out.push({ t: new Date(start + i * HOUR_MS), valueUsd: base + i })
  }
  return out
}

function makeStooqBars(args: {
  totalDays: number
  endMs: number
  startClose?: number
}): Array<{ t: Date; close: number }> {
  const start = args.endMs - (args.totalDays - 1) * DAY_MS
  const base = args.startClose ?? 5_000
  const out: Array<{ t: Date; close: number }> = []

  for (let i = 0; i < args.totalDays; i++) {
    out.push({ t: new Date(start + i * DAY_MS), close: base + i })
  }
  return out
}

async function fetchBenchmarkSeries(args: {
  benchmarkId: string
  days: number
  interval: 'day' | 'hour'
}) {
  const { getBenchmarkSeries } = await import('./marketData')
  return await getBenchmarkSeries(args)
}

describe('marketData sp500 datasource', () => {
  beforeEach(async () => {
    delete process.env.LIVE_PRICES_DISABLED
    clearCacheForTests()
    vi.spyOn(Date, 'now').mockReturnValue(NOW_MS)

    stooqDailyMock.mockReset()
    coinGeckoDailySeriesMock.mockReset()
    coinGeckoHourlySeriesMock.mockReset()
    getCoinGeckoMetadataMock.mockReset()
    readBenchmarkPricePointsMock.mockReset()
    upsertBenchmarkPricePointsMock.mockReset()

    readBenchmarkPricePointsMock.mockResolvedValue([])
    upsertBenchmarkPricePointsMock.mockResolvedValue(undefined)
    getCoinGeckoMetadataMock.mockResolvedValue(undefined)

    const { clearMarketDataRateLimitStateForTests } =
      await import('./marketData')
    clearMarketDataRateLimitStateForTests()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    clearCacheForTests()
  })

  it('uses stooq for sp500 daily and keeps full requested window', async () => {
    stooqDailyMock.mockResolvedValue(
      makeStooqBars({
        totalDays: 500,
        endMs: NOW_MS - DAY_MS,
      }),
    )

    const series = await fetchBenchmarkSeries({
      benchmarkId: 'sp500',
      days: 365,
      interval: 'day',
    })

    expect(stooqDailyMock).toHaveBeenCalledTimes(1)
    expect(stooqDailyMock).toHaveBeenCalledWith({ symbol: '^spx' })
    expect(coinGeckoDailySeriesMock).not.toHaveBeenCalled()
    expect(series.id).toBe('sp500')
    expect(series.label).toBe('S&P 500')
    expect(series.points).toHaveLength(365)
    expect(formatUtcYMD(series.points[0].t)).toBe('2025-02-20')
    expect(formatUtcYMD(series.points[series.points.length - 1].t)).toBe(
      '2026-02-19',
    )
    expect(upsertBenchmarkPricePointsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        benchmarkId: 'sp500',
        interval: 'day',
        source: 'stooq',
      }),
    )
  })

  it('returns fresh DB benchmark points without external fetch', async () => {
    readBenchmarkPricePointsMock.mockResolvedValue(
      makeDailyPoints({
        totalDays: 30,
        endMs: NOW_MS,
      }),
    )

    const series = await fetchBenchmarkSeries({
      benchmarkId: 'sp500',
      days: 30,
      interval: 'day',
    })

    expect(stooqDailyMock).not.toHaveBeenCalled()
    expect(coinGeckoDailySeriesMock).not.toHaveBeenCalled()
    expect(upsertBenchmarkPricePointsMock).not.toHaveBeenCalled()
    expect(series.id).toBe('sp500')
    expect(series.points).toHaveLength(30)
  })

  it('keeps stale DB points for sp500 daily when stooq refresh fails', async () => {
    readBenchmarkPricePointsMock.mockResolvedValue(
      makeDailyPoints({
        totalDays: 30,
        endMs: NOW_MS - DAY_MS,
      }),
    )
    stooqDailyMock.mockRejectedValue(new Error('stooq unavailable'))

    const series = await fetchBenchmarkSeries({
      benchmarkId: 'sp500',
      days: 30,
      interval: 'day',
    })

    expect(stooqDailyMock).toHaveBeenCalledTimes(1)
    expect(coinGeckoDailySeriesMock).not.toHaveBeenCalled()
    expect(series.id).toBe('sp500')
    expect(series.points).toHaveLength(30)
    expect(formatUtcYMD(series.points[series.points.length - 1].t)).toBe(
      '2026-02-19',
    )
    expect(upsertBenchmarkPricePointsMock).not.toHaveBeenCalled()
    expect(readBenchmarkPricePointsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        benchmarkId: 'sp500',
        interval: 'day',
        allowedSources: ['manual', 'stooq'],
      }),
    )
  })

  it('returns empty sp500 daily series when stooq fails and DB has no data', async () => {
    stooqDailyMock.mockRejectedValue(new Error('stooq unavailable'))
    readBenchmarkPricePointsMock.mockResolvedValue([])

    const series = await fetchBenchmarkSeries({
      benchmarkId: 'sp500',
      days: 30,
      interval: 'day',
    })

    expect(stooqDailyMock).toHaveBeenCalledTimes(1)
    expect(coinGeckoDailySeriesMock).not.toHaveBeenCalled()
    expect(series.id).toBe('sp500')
    expect(series.points).toHaveLength(0)
    expect(upsertBenchmarkPricePointsMock).not.toHaveBeenCalled()
  })

  it('keeps CoinGecko hourly path for sp500 1d range', async () => {
    coinGeckoHourlySeriesMock.mockResolvedValue(
      makeHourlyPoints({
        totalHours: 24,
        endMs: NOW_MS,
      }),
    )

    const series = await fetchBenchmarkSeries({
      benchmarkId: 'sp500',
      days: 1,
      interval: 'hour',
    })

    expect(stooqDailyMock).not.toHaveBeenCalled()
    expect(coinGeckoHourlySeriesMock).toHaveBeenCalledTimes(1)
    expect(coinGeckoHourlySeriesMock).toHaveBeenCalledWith({
      id: 'spdr-s-p-500-etf-ondo-tokenized-etf',
      days: 1,
    })
    expect(series.id).toBe('sp500')
    expect(series.points).toHaveLength(24)
    expect(upsertBenchmarkPricePointsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        benchmarkId: 'sp500',
        interval: 'hour',
        source: 'coingecko',
      }),
    )
  })
})
