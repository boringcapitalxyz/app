import { describe, expect, it } from 'vitest'

import { computePortfolioBenchmarkComparisons } from './portfolioBenchmarkComparisons'

describe('portfolioBenchmarkComparisons', () => {
  it('uses current time for running benchmark comparisons', () => {
    const now = new Date('2026-02-02T00:00:00Z')
    const dayBefore = new Date('2026-02-01T00:00:00Z')

    const res = computePortfolioBenchmarkComparisons({
      interval: 'day',
      now,
      benchmarks: {
        btc: [
          { t: dayBefore, valueUsd: 100 },
          { t: now, valueUsd: 130 },
        ],
        sp500: [
          { t: dayBefore, valueUsd: 100 },
          { t: now, valueUsd: 111 },
        ],
        gold: [
          { t: dayBefore, valueUsd: 100 },
          { t: now, valueUsd: 96 },
        ],
      },
      investments: [
        {
          investedUsd: '100.00',
          valueUsd: '118.00',
          pnlUsd: '18.00',
          pnlPct: '18.00',
          investmentId: 'o1',
          bucketId: 'b1',
          bucketName: 'Bucket One',
          createdAt: dayBefore,
          openAt: dayBefore,
          status: 'RUNNING',
        },
      ],
    })

    expect(res.find((r) => r.id === 'btc')?.relativePctPoints).toBeCloseTo(-12)
    expect(res.find((r) => r.id === 'sp500')?.relativePctPoints).toBeCloseTo(7)
    expect(res.find((r) => r.id === 'gold')?.relativePctPoints).toBeCloseTo(22)
  })

  it('uses previous daily point for same-day closed benchmark windows', () => {
    const dayBefore = new Date('2026-02-18T00:00:00Z')
    const sameDay = new Date('2026-02-19T00:00:00Z')
    const opened = new Date('2026-02-19T04:48:48Z')
    const closed = new Date('2026-02-19T05:10:30Z')

    const res = computePortfolioBenchmarkComparisons({
      interval: 'day',
      benchmarks: {
        btc: [
          { t: dayBefore, valueUsd: 100 },
          { t: sameDay, valueUsd: 102 },
        ],
        sp500: [
          { t: dayBefore, valueUsd: 100 },
          { t: sameDay, valueUsd: 101 },
        ],
        gold: [
          { t: dayBefore, valueUsd: 100 },
          { t: sameDay, valueUsd: 99 },
        ],
      },
      investments: [
        {
          investedUsd: '100.00',
          valueUsd: '101.00',
          pnlUsd: '1.00',
          pnlPct: '1.00',
          investmentId: 'o1',
          bucketId: 'b1',
          bucketName: 'Bucket One',
          createdAt: opened,
          openAt: opened,
          closeAt: closed,
          status: 'CLOSED',
        },
      ],
    })

    expect(res.find((r) => r.id === 'btc')?.relativePctPoints).toBeCloseTo(-1)
    expect(res.find((r) => r.id === 'sp500')?.relativePctPoints).toBeCloseTo(0)
    expect(res.find((r) => r.id === 'gold')?.relativePctPoints).toBeCloseTo(2)
  })

  it('hides benchmark comparisons below coverage threshold', () => {
    const now = new Date('2026-02-02T00:00:00Z')
    const dayBefore = new Date('2026-02-01T00:00:00Z')

    const res = computePortfolioBenchmarkComparisons({
      interval: 'day',
      now,
      benchmarks: {
        btc: [
          { t: dayBefore, valueUsd: 100 },
          { t: now, valueUsd: 100 },
        ],
        sp500: [
          { t: dayBefore, valueUsd: 100 },
          { t: now, valueUsd: 100 },
        ],
        gold: [
          { t: dayBefore, valueUsd: 100 },
          { t: now, valueUsd: 100 },
        ],
      },
      investments: [
        {
          investedUsd: '100.00',
          valueUsd: '120.00',
          pnlUsd: '20.00',
          pnlPct: '20.00',
          investmentId: 'o1',
          bucketId: 'b1',
          bucketName: 'Bucket One',
          createdAt: dayBefore,
          status: 'RUNNING',
        },
      ],
      pnlSummary: {
        costBasisUsd: '1000.00',
        valueUsd: '1100.00',
        pnlUsd: '100.00',
        pnlPct: '10.00',
      },
    })

    expect(res.map((item) => item.relativePctPoints)).toEqual([
      null,
      null,
      null,
    ])
  })

  it('uses snapshot totals for portfolio return baseline', () => {
    const dayBefore = new Date('2026-02-01T00:00:00Z')
    const now = new Date('2026-02-02T00:00:00Z')

    const res = computePortfolioBenchmarkComparisons({
      interval: 'day',
      now,
      benchmarks: {
        btc: [
          { t: dayBefore, valueUsd: 100 },
          { t: now, valueUsd: 100 },
        ],
        sp500: [
          { t: dayBefore, valueUsd: 100 },
          { t: now, valueUsd: 100 },
        ],
        gold: [
          { t: dayBefore, valueUsd: 100 },
          { t: now, valueUsd: 100 },
        ],
      },
      investments: [
        {
          investedUsd: '100.00',
          valueUsd: '120.00',
          pnlUsd: '20.00',
          pnlPct: '20.00',
          investmentId: 'o1',
          bucketId: 'b1',
          bucketName: 'Bucket One',
          createdAt: dayBefore,
          openAt: dayBefore,
          status: 'RUNNING',
        },
      ],
      pnlSummary: {
        costBasisUsd: '200.00',
        valueUsd: '240.00',
        pnlUsd: '40.00',
        pnlPct: '20.00',
      },
    })

    expect(res.find((r) => r.id === 'btc')?.relativePctPoints).toBeCloseTo(20)
    expect(res.find((r) => r.id === 'sp500')?.relativePctPoints).toBeCloseTo(20)
    expect(res.find((r) => r.id === 'gold')?.relativePctPoints).toBeCloseTo(20)
  })
})
