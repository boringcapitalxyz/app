import { describe, expect, it } from 'vitest'

import { summarizeSeriesPerformance } from './seriesPerformance'

describe('seriesPerformance', () => {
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

  it('uses prior day bucket when start and end resolve to the same day', () => {
    const res = summarizeSeriesPerformance({
      series: [
        { t: new Date('2025-01-01T00:00:00Z'), valueUsd: 100 },
        { t: new Date('2025-01-02T00:00:00Z'), valueUsd: 110 },
      ],
      startAt: new Date('2025-01-02T12:00:00Z'),
      endAt: new Date('2025-01-02T23:59:59Z'),
      interval: 'day',
    })

    expect(res?.startAt.toISOString()).toBe('2025-01-01T00:00:00.000Z')
    expect(res?.endAt.toISOString()).toBe('2025-01-02T00:00:00.000Z')
    expect(res?.returnPct).toBeCloseTo((110 - 100) / 100, 10)
  })

  it('uses prior hour bucket when start and end resolve to the same hour', () => {
    const res = summarizeSeriesPerformance({
      series: [
        { t: new Date('2025-01-01T10:00:00Z'), valueUsd: 100 },
        { t: new Date('2025-01-01T11:00:00Z'), valueUsd: 104 },
      ],
      startAt: new Date('2025-01-01T11:10:00Z'),
      endAt: new Date('2025-01-01T11:50:00Z'),
      interval: 'hour',
    })

    expect(res?.startAt.toISOString()).toBe('2025-01-01T10:00:00.000Z')
    expect(res?.endAt.toISOString()).toBe('2025-01-01T11:00:00.000Z')
    expect(res?.returnPct).toBeCloseTo((104 - 100) / 100, 10)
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
      interval: 'day',
    })

    expect(res?.endAt.toISOString()).toBe('2025-01-02T00:00:00.000Z')
    expect(res?.returnPct).toBeCloseTo((110 - 100) / 100, 10)
  })
})
