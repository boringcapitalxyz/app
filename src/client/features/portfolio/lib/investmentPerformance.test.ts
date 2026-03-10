import { describe, expect, it } from 'vitest'

import {
  buildInvestmentAssetPerformanceRows,
  sliceComparisonToOpenCloseWindow,
} from './investmentPerformance'

import type { BenchmarkPoint, Order } from '@/shared/domain/types'

function series(points: Array<[string, number]>): Array<BenchmarkPoint> {
  return points.map(([iso, valueUsd]) => ({ t: new Date(iso), valueUsd }))
}

function isoList(points: Array<BenchmarkPoint>): Array<string> {
  return points.map((point) => point.t.toISOString())
}

function buildComparison() {
  const points = series([
    ['2025-01-01T00:00:00.000Z', 100],
    ['2025-01-02T00:00:00.000Z', 110],
    ['2025-01-03T00:00:00.000Z', 120],
    ['2025-01-04T00:00:00.000Z', 130],
    ['2025-01-05T00:00:00.000Z', 140],
  ])

  return {
    interval: 'day' as const,
    bucket: points,
    componentSeries: [{ assetId: 'near', points }],
    benchmarks: [{ id: 'btc', label: 'BTC', points }],
  }
}

function quoteLeg(
  overrides: Partial<Order['quote']['legs'][number]> = {},
): Order['quote']['legs'][number] {
  return {
    assetId: 'nep141:near',
    weightBps: 2_500,
    spendAmount: '100',
    ...overrides,
  }
}

function swapLeg(
  overrides: Partial<Order['swapLegs'][number]> = {},
): Order['swapLegs'][number] {
  const base: Order['swapLegs'][number] = {
    destinationAssetId: 'nep141:near',
    depositAddress: 'receiver.testnet',
    depositType: 'INTENTS',
    amountIn: '100',
    amountInFormatted: '100',
    minAmountOut: '1',
    amountOutFormatted: '1',
    status: 'SUCCESS',
  }

  return {
    ...base,
    ...overrides,
    depositType: overrides.depositType ?? base.depositType,
  }
}

describe('sliceComparisonToOpenCloseWindow', () => {
  it('slices all series to lifecycle open -> close window', () => {
    const res = sliceComparisonToOpenCloseWindow({
      comparison: buildComparison(),
      performanceStartAt: new Date('2025-01-02T12:00:00.000Z'),
      performanceEndAt: new Date('2025-01-04T12:00:00.000Z'),
      orderCreatedAt: new Date('2025-01-01T00:00:00.000Z'),
      nowMs: new Date('2025-01-10T00:00:00.000Z').getTime(),
    })

    expect(isoList(res?.bucket ?? [])).toEqual([
      '2025-01-02T00:00:00.000Z',
      '2025-01-03T00:00:00.000Z',
      '2025-01-04T00:00:00.000Z',
    ])
    expect(isoList(res?.componentSeries[0]?.points ?? [])).toEqual([
      '2025-01-02T00:00:00.000Z',
      '2025-01-03T00:00:00.000Z',
      '2025-01-04T00:00:00.000Z',
    ])
    expect(isoList(res?.benchmarks[0]?.points ?? [])).toEqual([
      '2025-01-02T00:00:00.000Z',
      '2025-01-03T00:00:00.000Z',
      '2025-01-04T00:00:00.000Z',
    ])
  })

  it('uses open -> now when close is missing', () => {
    const res = sliceComparisonToOpenCloseWindow({
      comparison: buildComparison(),
      performanceStartAt: new Date('2025-01-02T12:00:00.000Z'),
      orderCreatedAt: new Date('2025-01-01T00:00:00.000Z'),
      nowMs: new Date('2025-01-03T12:00:00.000Z').getTime(),
    })

    expect(isoList(res?.bucket ?? [])).toEqual([
      '2025-01-02T00:00:00.000Z',
      '2025-01-03T00:00:00.000Z',
    ])
  })

  it('falls back to order.createdAt when explicit open is missing', () => {
    const res = sliceComparisonToOpenCloseWindow({
      comparison: buildComparison(),
      orderCreatedAt: new Date('2025-01-03T12:00:00.000Z'),
      performanceEndAt: new Date('2025-01-04T12:00:00.000Z'),
      nowMs: new Date('2025-01-10T00:00:00.000Z').getTime(),
    })

    expect(isoList(res?.bucket ?? [])).toEqual([
      '2025-01-03T00:00:00.000Z',
      '2025-01-04T00:00:00.000Z',
    ])
  })

  it('returns null when close is before open bucket', () => {
    const res = sliceComparisonToOpenCloseWindow({
      comparison: buildComparison(),
      performanceStartAt: new Date('2025-01-03T12:00:00.000Z'),
      performanceEndAt: new Date('2025-01-01T12:00:00.000Z'),
      orderCreatedAt: new Date('2025-01-01T00:00:00.000Z'),
      nowMs: new Date('2025-01-10T00:00:00.000Z').getTime(),
    })

    expect(res).toBeNull()
  })

  it('aligns open by hour when comparison interval is hourly', () => {
    const points = series([
      ['2025-01-03T09:00:00.000Z', 100],
      ['2025-01-03T10:00:00.000Z', 101],
      ['2025-01-03T11:00:00.000Z', 102],
      ['2025-01-03T12:00:00.000Z', 103],
    ])
    const res = sliceComparisonToOpenCloseWindow({
      comparison: {
        interval: 'hour',
        bucket: points,
        componentSeries: [{ assetId: 'near', points }],
        benchmarks: [{ id: 'btc', label: 'BTC', points }],
      },
      performanceStartAt: new Date('2025-01-03T10:30:00.000Z'),
      orderCreatedAt: new Date('2025-01-03T08:00:00.000Z'),
      nowMs: new Date('2025-01-03T11:30:00.000Z').getTime(),
    })

    expect(isoList(res?.bucket ?? [])).toEqual([
      '2025-01-03T10:00:00.000Z',
      '2025-01-03T11:00:00.000Z',
    ])
  })
})

describe('buildInvestmentAssetPerformanceRows', () => {
  it('derives open/close USD values from order quote data', () => {
    const rows = buildInvestmentAssetPerformanceRows({
      legs: [
        quoteLeg({
          assetId: 'a1',
          spendAmountUsd: '120',
          estimatedOutAmountFormatted: '9.9',
        }),
        quoteLeg({
          assetId: 'a2',
          spendAmountUsd: '220',
          estimatedOutAmountFormatted: '8.8',
        }),
        quoteLeg({
          assetId: 'a3',
          estimatedOutAmountFormatted: '7.7',
        }),
        quoteLeg({
          assetId: 'a4',
        }),
      ],
      swapLegs: [
        swapLeg({
          destinationAssetId: 'a1',
          amountOutFormatted: '1.1',
          swapDetails: { amountOutFormatted: '1.2' },
        }),
        swapLeg({
          destinationAssetId: 'a2',
          amountOutFormatted: '2.2',
        }),
      ],
      closeQuoteLegs: [
        {
          assetId: 'a1',
          weightBps: 10_000,
          spendAmount: '1.2',
          spendAmountUsd: '150',
        },
        {
          assetId: 'a2',
          weightBps: 10_000,
          spendAmount: '2.2',
          spendAmountUsd: '198',
        },
      ],
    })

    expect(rows.map((row) => row.amountDisplay)).toEqual([
      '1.2',
      '2.2',
      '7.7',
      null,
    ])
    expect(rows[0]?.openValueUsd).toBe(120)
    expect(rows[0]?.closeValueUsd).toBe(150)
    expect(rows[0]?.absoluteChange).toBe(30)
    expect(rows[0]?.relativeChange).toBe(0.25)
    expect(rows[0]?.valueSource).toBe('quote')
    expect(rows[0]?.symbol).toBe('a1')
    expect(rows[1]?.openValueUsd).toBe(220)
    expect(rows[1]?.closeValueUsd).toBe(198)
    expect(rows[1]?.absoluteChange).toBe(-22)
    expect(rows[1]?.relativeChange).toBeCloseTo(-0.1, 6)
  })

  it('uses fallback component token metadata for symbol/icon', () => {
    const rows = buildInvestmentAssetPerformanceRows({
      legs: [
        quoteLeg({
          assetId: 'a1',
          token: { symbol: '  ', icon: ' ' },
        }),
      ],
      swapLegs: [swapLeg({ destinationAssetId: 'a1' })],
      fallbackComponents: [
        {
          assetId: 'a1',
          weightBps: 10_000,
          token: { symbol: 'AAA', icon: 'https://example.com/a1.png' },
        },
      ],
    })

    expect(rows[0]?.symbol).toBe('AAA')
    expect(rows[0]?.icon).toBe('https://example.com/a1.png')
  })

  it('uses close quote USD values even when quantity inference is unavailable', () => {
    const rows = buildInvestmentAssetPerformanceRows({
      legs: [quoteLeg({ assetId: 'a1', spendAmountUsd: '100' })],
      swapLegs: [swapLeg({ destinationAssetId: 'a1' })],
      closeQuoteLegs: [
        quoteLeg({
          assetId: 'a1',
          spendAmount: 'ALL',
          spendAmountUsd: '120',
        }),
      ],
    })

    expect(rows[0]?.openValueUsd).toBe(100)
    expect(rows[0]?.closeValueUsd).toBe(120)
    expect(rows[0]?.absoluteChange).toBe(20)
    expect(rows[0]?.relativeChange).toBe(0.2)
    expect(rows[0]?.valueSource).toBe('quote')
  })

  it('returns null delta when order spend usd is missing', () => {
    const rows = buildInvestmentAssetPerformanceRows({
      legs: [quoteLeg({ assetId: 'a1' })],
      swapLegs: [
        swapLeg({ destinationAssetId: 'a1', amountOutFormatted: '1' }),
      ],
      closeQuoteLegs: [
        quoteLeg({
          assetId: 'a1',
          spendAmount: '1',
          spendAmountUsd: '110',
        }),
      ],
    })

    expect(rows[0]?.openValueUsd).toBeNull()
    expect(rows[0]?.closeValueUsd).toBe(110)
    expect(rows[0]?.absoluteChange).toBeNull()
    expect(rows[0]?.relativeChange).toBeNull()
  })

  it('uses current holdings values for skipped legs and current holdings amount display', () => {
    const rows = buildInvestmentAssetPerformanceRows({
      legs: [
        quoteLeg({
          assetId: 'btc',
          spendAmountUsd: '5',
          estimatedOutAmountFormatted: '0.00021456',
          token: { symbol: 'BTC' },
        }),
      ],
      swapLegs: [
        swapLeg({
          destinationAssetId: 'btc',
          amountOutFormatted: '0.00021456',
        }),
      ],
      currentHoldings: [
        {
          assetId: 'btc',
          symbol: 'BTC',
          icon: null,
          amountFormatted: '0.00007139',
          markPriceUsd: 70_000,
          valueUsd: 4.9973,
        },
      ],
      skippedLegs: [
        {
          assetId: 'btc',
          symbol: 'BTC',
          reason: 'TOO_SMALL_OR_UNROUTABLE',
        },
      ],
    })

    expect(rows[0]?.amountDisplay).toBe('0.00007139')
    expect(rows[0]?.openValueUsd).toBe(5)
    expect(rows[0]?.closeValueUsd).toBeCloseTo(4.9973, 6)
    expect(rows[0]?.absoluteChange).toBeCloseTo(-0.0027, 6)
    expect(rows[0]?.relativeChange).toBeCloseTo(-0.00054, 6)
    expect(rows[0]?.valueSource).toBe('mark')
  })

  it('groups duplicate legs by assetId and sums display amounts', () => {
    const rows = buildInvestmentAssetPerformanceRows({
      legs: [
        quoteLeg({
          assetId: 'a1',
          weightBps: 5_000,
          spendAmountUsd: '120',
        }),
        quoteLeg({
          assetId: 'a2',
          weightBps: 5_000,
          spendAmountUsd: '340',
        }),
        quoteLeg({
          assetId: 'a1',
          weightBps: 5_000,
          spendAmountUsd: '30',
        }),
      ],
      swapLegs: [
        swapLeg({
          destinationAssetId: 'a1',
          amountOutFormatted: '1.2',
        }),
        swapLeg({
          destinationAssetId: 'a2',
          amountOutFormatted: '3.4',
        }),
        swapLeg({
          destinationAssetId: 'a1',
          amountOutFormatted: '0.03',
        }),
      ],
      closeQuoteLegs: [
        quoteLeg({
          assetId: 'a1',
          spendAmount: '1.2',
          spendAmountUsd: '180',
        }),
        quoteLeg({
          assetId: 'a1',
          spendAmount: '0.03',
          spendAmountUsd: '4.5',
        }),
        quoteLeg({
          assetId: 'a2',
          spendAmount: '3.4',
          spendAmountUsd: '374',
        }),
      ],
      fallbackComponents: [
        {
          assetId: 'a1',
          weightBps: 7_000,
          token: { symbol: 'AAA', icon: 'https://example.com/a1.png' },
        },
        {
          assetId: 'a2',
          weightBps: 3_000,
          token: { symbol: 'BBB', icon: 'https://example.com/a2.png' },
        },
      ],
    })

    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      assetId: 'a1',
      amountDisplay: '1.23',
      investmentWeightBps: 7_000,
      symbol: 'AAA',
    })
    expect(rows[1]).toMatchObject({
      assetId: 'a2',
      amountDisplay: '3.4',
      investmentWeightBps: 3_000,
      symbol: 'BBB',
    })
    expect(rows[0]?.openValueUsd).toBe(150)
    expect(rows[0]?.closeValueUsd).toBe(184.5)
    expect(rows[0]?.absoluteChange).toBeCloseTo(34.5, 6)
    expect(rows[1]?.openValueUsd).toBe(340)
    expect(rows[1]?.closeValueUsd).toBe(374)
    expect(rows[1]?.absoluteChange).toBe(34)
  })
})
