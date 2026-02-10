import { describe, expect, it, vi } from 'vitest'

import { daysWindowSince, summarizePerformanceFromSeries } from './feed'

describe('feed', () => {
  it('computes a bounded day window', () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2025, 0, 31))

    expect(daysWindowSince(new Date(Date.UTC(2025, 0, 31)))).toBe(1)
    expect(daysWindowSince(new Date(Date.UTC(2025, 0, 30)))).toBe(2)
    expect(daysWindowSince(new Date(Date.UTC(2024, 11, 31)))).toBe(32)
    expect(
      daysWindowSince(new Date(Date.UTC(2023, 0, 1)), Date.now(), 10),
    ).toBe(10)
    expect(daysWindowSince(new Date(Date.UTC(2026, 0, 1)))).toBe(1)

    vi.restoreAllMocks()
  })

  it('summarizes performance from a daily series aligned to startAt day', () => {
    const series = [
      { t: new Date('2025-01-03T00:00:00Z'), valueUsd: 105 },
      { t: new Date('2025-01-01T00:00:00Z'), valueUsd: 100 },
      { t: new Date('2025-01-02T00:00:00Z'), valueUsd: 110 },
    ]

    const res = summarizePerformanceFromSeries({
      series,
      startAt: new Date('2025-01-02T12:00:00Z'),
    })

    expect(res?.startAt.toISOString()).toBe('2025-01-02T00:00:00.000Z')
    expect(res?.startValueUsd).toBe(110)
    expect(res?.endAt.toISOString()).toBe('2025-01-03T00:00:00.000Z')
    expect(res?.endValueUsd).toBe(105)
    expect(res?.returnPct).toBeCloseTo((105 - 110) / 110, 10)
  })

  it('returns 0% if startAt is after the series range', () => {
    const series = [
      { t: new Date('2025-01-01T00:00:00Z'), valueUsd: 100 },
      { t: new Date('2025-01-02T00:00:00Z'), valueUsd: 110 },
    ]

    const res = summarizePerformanceFromSeries({
      series,
      startAt: new Date('2025-02-01T00:00:00Z'),
    })

    expect(res?.startAt.toISOString()).toBe('2025-01-02T00:00:00.000Z')
    expect(res?.endAt.toISOString()).toBe('2025-01-02T00:00:00.000Z')
    expect(res?.returnPct).toBe(0)
  })

  it('uses the prior bucket when startAt lands on the last series day (avoid misleading 0% for same-day orders)', () => {
    const series = [
      { t: new Date('2025-01-01T00:00:00Z'), valueUsd: 100 },
      { t: new Date('2025-01-02T00:00:00Z'), valueUsd: 110 },
    ]

    const res = summarizePerformanceFromSeries({
      series,
      startAt: new Date('2025-01-02T12:00:00Z'),
    })

    expect(res?.startAt.toISOString()).toBe('2025-01-01T00:00:00.000Z')
    expect(res?.startValueUsd).toBe(100)
    expect(res?.endAt.toISOString()).toBe('2025-01-02T00:00:00.000Z')
    expect(res?.endValueUsd).toBe(110)
    expect(res?.returnPct).toBeCloseTo((110 - 100) / 100, 10)
  })
})
