import { describe, expect, it } from 'vitest'

import { sliceComparisonToOpenCloseWindow } from './investmentPerformance'

import type { BenchmarkPoint } from '@/shared/domain/types'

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
    basket: points,
    componentSeries: [{ assetId: 'near', points }],
    benchmarks: [{ id: 'btc', label: 'BTC', points }],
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

    expect(isoList(res?.basket ?? [])).toEqual([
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

    expect(isoList(res?.basket ?? [])).toEqual([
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

    expect(isoList(res?.basket ?? [])).toEqual([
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
        basket: points,
        componentSeries: [{ assetId: 'near', points }],
        benchmarks: [{ id: 'btc', label: 'BTC', points }],
      },
      performanceStartAt: new Date('2025-01-03T10:30:00.000Z'),
      orderCreatedAt: new Date('2025-01-03T08:00:00.000Z'),
      nowMs: new Date('2025-01-03T11:30:00.000Z').getTime(),
    })

    expect(isoList(res?.basket ?? [])).toEqual([
      '2025-01-03T10:00:00.000Z',
      '2025-01-03T11:00:00.000Z',
    ])
  })
})
