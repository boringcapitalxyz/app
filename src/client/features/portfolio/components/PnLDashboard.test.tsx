import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { RouterContextProvider, createRouter } from '@tanstack/react-router'

import { PnLDashboard } from './PnLDashboard'

import type { ReactElement } from 'react'

import { routeTree } from '@/routeTree.gen'

function renderWithRouter(ui: ReactElement) {
  const router = createRouter({
    routeTree,
    context: {
      queryClient: new QueryClient(),
      trpc: {} as any,
    },
  })

  return render(
    <RouterContextProvider router={router}>{ui}</RouterContextProvider>,
  )
}

describe('PnLDashboard', () => {
  it('shows an empty state when disconnected', () => {
    renderWithRouter(
      <PnLDashboard
        benchmarks={{ btc: [], sp500: [], gold: [] }}
        investments={[]}
        intentsAccountId={null}
      />,
    )

    screen.getByText('Connect your wallet to view portfolio PnL.')
    expect(screen.queryByText('Cost basis')).toBeNull()
  })

  it('aggregates investments into portfolio totals', () => {
    const now = new Date('2026-02-02T00:00:00Z')

    renderWithRouter(
      <PnLDashboard
        benchmarks={{ btc: [], sp500: [], gold: [] }}
        investments={[
          {
            investedUsd: '100.00',
            valueUsd: '120.00',
            pnlUsd: '20.00',
            pnlPct: '20.00',
            orderId: 'o1',
            basketId: 'b1',
            basketName: 'Basket One',
            boughtAt: now,
            performance: null,
            status: 'OPEN',
          },
          {
            investedUsd: '50.00',
            valueUsd: '40.00',
            pnlUsd: '-10.00',
            pnlPct: '-20.00',
            orderId: 'o2',
            basketId: 'b2',
            basketName: 'Basket Two',
            boughtAt: now,
            performance: null,
            status: 'OPEN',
          },
        ]}
        intentsAccountId="demo.near"
      />,
    )

    screen.getByText('Cost basis')
    screen.getByText('$150.00')
    screen.getByText('$160.00')
    screen.getByText('$10.00')
    screen.getByText('6.67%')
  })

  it('falls back to order totals when snapshot returns zeros', () => {
    const now = new Date('2026-02-02T00:00:00Z')

    renderWithRouter(
      <PnLDashboard
        benchmarks={{ btc: [], sp500: [], gold: [] }}
        investments={[
          {
            investedUsd: '100.00',
            valueUsd: '120.00',
            pnlUsd: '20.00',
            pnlPct: '20.00',
            orderId: 'o1',
            basketId: 'b1',
            basketName: 'Basket One',
            boughtAt: now,
            performance: null,
            status: 'OPEN',
          },
          {
            investedUsd: '50.00',
            valueUsd: '40.00',
            pnlUsd: '-10.00',
            pnlPct: '-20.00',
            orderId: 'o2',
            basketId: 'b2',
            basketName: 'Basket Two',
            boughtAt: now,
            performance: null,
            status: 'OPEN',
          },
        ]}
        intentsAccountId="demo.near"
        pnlSummary={{
          costBasisUsd: '0.00',
          valueUsd: '0.00',
          pnlUsd: '0.00',
          pnlPct: '0.00',
        }}
      />,
    )

    // Snapshot totals are zeros, but we still have successful investments.
    // The UI should not show an empty $0.00 portfolio in this case.
    screen.getByText('$150.00')
    screen.getByText('$160.00')
  })

  it('shows benchmark comparisons when only some investments have coverage', () => {
    const old = new Date('2025-01-01T00:00:00Z')
    const now = new Date('2026-02-02T00:00:00Z')
    const dayBefore = new Date('2026-02-01T00:00:00Z')

    renderWithRouter(
      <PnLDashboard
        benchmarks={{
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
        }}
        investments={[
          {
            investedUsd: '10.00',
            valueUsd: '11.00',
            pnlUsd: '1.00',
            pnlPct: '10.00',
            orderId: 'o1',
            basketId: 'b1',
            basketName: 'Basket One',
            boughtAt: old,
            performance: null,
            status: 'OPEN',
          },
          {
            investedUsd: '100.00',
            valueUsd: '120.00',
            pnlUsd: '20.00',
            pnlPct: '20.00',
            orderId: 'o2',
            basketId: 'b2',
            basketName: 'Basket Two',
            boughtAt: now,
            performance: null,
            status: 'OPEN',
          },
        ]}
        intentsAccountId="demo.near"
      />,
    )

    // Only the newer investment has benchmark series coverage; we should still
    // show the benchmark comparison (and not fall back to "—" for the entire section).
    screen.getAllByText('+19.09%')
  })

  it('shows dashes for benchmarks when all investments are closed', () => {
    const now = new Date('2026-02-02T00:00:00Z')
    const dayBefore = new Date('2026-02-01T00:00:00Z')

    renderWithRouter(
      <PnLDashboard
        benchmarks={{
          btc: [
            { t: dayBefore, valueUsd: 100 },
            { t: now, valueUsd: 130 },
          ],
          sp500: [
            { t: dayBefore, valueUsd: 100 },
            { t: now, valueUsd: 130 },
          ],
          gold: [
            { t: dayBefore, valueUsd: 100 },
            { t: now, valueUsd: 130 },
          ],
        }}
        investments={[
          {
            investedUsd: '100.00',
            valueUsd: '120.00',
            pnlUsd: '20.00',
            pnlPct: '20.00',
            orderId: 'o1',
            basketId: 'b1',
            basketName: 'Basket One',
            boughtAt: dayBefore,
            performance: {
              startAt: dayBefore,
              startValueUsd: 100,
              endAt: now,
              endValueUsd: 120,
              returnPct: 0.2,
            },
            status: 'CLOSED',
            closedAt: now,
          },
        ]}
        intentsAccountId="demo.near"
      />,
    )

    screen.getByText('VS BENCHMARKS')
    expect(screen.getAllByText('—')).toHaveLength(3)
  })

  it('hides benchmarks when visible open rows are a small subset of portfolio exposure', () => {
    const now = new Date('2026-02-02T00:00:00Z')
    const dayBefore = new Date('2026-02-01T00:00:00Z')

    renderWithRouter(
      <PnLDashboard
        benchmarks={{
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
        }}
        investments={[
          {
            investedUsd: '100.00',
            valueUsd: '120.00',
            pnlUsd: '20.00',
            pnlPct: '20.00',
            orderId: 'o1',
            basketId: 'b1',
            basketName: 'Basket One',
            boughtAt: dayBefore,
            performance: {
              startAt: dayBefore,
              startValueUsd: 100,
              endAt: now,
              endValueUsd: 120,
              returnPct: 0.2,
            },
            status: 'OPEN',
          },
        ]}
        intentsAccountId="demo.near"
        pnlSummary={{
          costBasisUsd: '1000.00',
          valueUsd: '1100.00',
          pnlUsd: '100.00',
          pnlPct: '10.00',
        }}
      />,
    )

    screen.getByText('VS BENCHMARKS')
    expect(screen.getAllByText('—')).toHaveLength(3)
  })
})
