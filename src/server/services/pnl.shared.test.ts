import { describe, expect, it } from 'vitest'

import {
  computePnlFromInvestedAndReturn,
  summarizeSeriesPerformance,
} from './pnl.shared'

describe('pnl.shared', () => {
  it('returns null when series is empty', () => {
    const res = summarizeSeriesPerformance({
      series: [],
      startAt: new Date('2025-01-01T00:00:00Z'),
    })

    expect(res).toBeNull()
  })

  it('returns 0% when start is after the series range', () => {
    const res = summarizeSeriesPerformance({
      series: [
        { t: new Date('2025-01-01T00:00:00Z'), valueUsd: 100 },
        { t: new Date('2025-01-02T00:00:00Z'), valueUsd: 110 },
      ],
      startAt: new Date('2025-02-01T00:00:00Z'),
    })

    expect(res?.startAt.toISOString()).toBe('2025-01-02T00:00:00.000Z')
    expect(res?.endAt.toISOString()).toBe('2025-01-02T00:00:00.000Z')
    expect(res?.returnPct).toBe(0)
  })

  it('uses prior bucket when start and end resolve to the same day bucket', () => {
    const res = summarizeSeriesPerformance({
      series: [
        { t: new Date('2025-01-01T00:00:00Z'), valueUsd: 100 },
        { t: new Date('2025-01-02T00:00:00Z'), valueUsd: 110 },
      ],
      startAt: new Date('2025-01-02T12:00:00Z'),
      endAt: new Date('2025-01-02T23:59:59Z'),
    })

    expect(res?.startAt.toISOString()).toBe('2025-01-01T00:00:00.000Z')
    expect(res?.endAt.toISOString()).toBe('2025-01-02T00:00:00.000Z')
    expect(res?.returnPct).toBeCloseTo((110 - 100) / 100, 10)
  })

  it('respects endAt bound when selecting the performance window', () => {
    const res = summarizeSeriesPerformance({
      series: [
        { t: new Date('2025-01-01T00:00:00Z'), valueUsd: 100 },
        { t: new Date('2025-01-02T00:00:00Z'), valueUsd: 110 },
        { t: new Date('2025-01-03T00:00:00Z'), valueUsd: 130 },
      ],
      startAt: new Date('2025-01-01T00:00:00Z'),
      endAt: new Date('2025-01-02T23:59:59Z'),
    })

    expect(res?.endAt.toISOString()).toBe('2025-01-02T00:00:00.000Z')
    expect(res?.returnPct).toBeCloseTo((110 - 100) / 100, 10)
  })

  it('computes pnl fields from invested amount and return ratio', () => {
    const res = computePnlFromInvestedAndReturn({
      investedUsd: 200,
      returnPct: 0.15,
    })

    expect(res.investedUsd).toBe(200)
    expect(res.valueUsd).toBeCloseTo(230, 10)
    expect(res.pnlUsd).toBeCloseTo(30, 10)
    expect(res.pnlPct).toBeCloseTo(15, 10)
  })
})
