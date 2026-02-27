import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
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
    expect(screen.queryByText('Cost Basis')).toBeNull()
  })

  it('shows a loading state during initial dashboard load', () => {
    renderWithRouter(
      <PnLDashboard
        benchmarks={{ btc: [], sp500: [], gold: [] }}
        investments={[]}
        intentsAccountId="demo.near"
        isInitialLoad
      />,
    )

    screen.getByText('Loading…')
    expect(screen.queryByText('Cost Basis')).toBeNull()
    expect(screen.queryByText('No investments yet.')).toBeNull()
  })

  it('prioritizes wallet connection state over initial loading', () => {
    renderWithRouter(
      <PnLDashboard
        benchmarks={{ btc: [], sp500: [], gold: [] }}
        investments={[]}
        intentsAccountId={null}
        isInitialLoad
      />,
    )

    screen.getByText('Connect your wallet to view portfolio PnL.')
    expect(screen.queryByText('Loading…')).toBeNull()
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
            investmentId: 'o1',
            bucketId: 'b1',
            bucketName: 'Bucket One',
            createdAt: now,
            status: 'RUNNING',
          },
          {
            investedUsd: '50.00',
            valueUsd: '40.00',
            pnlUsd: '-10.00',
            pnlPct: '-20.00',
            investmentId: 'o2',
            bucketId: 'b2',
            bucketName: 'Bucket Two',
            createdAt: now,
            status: 'RUNNING',
          },
        ]}
        intentsAccountId="demo.near"
      />,
    )

    screen.getByText('Cost Basis')
    screen.getByText('$150.00')
    screen.getByText('$160.00')
    screen.getByText('+$10.00')
    screen.getByText('+6.67%')
  })

  it('keeps totals investment-first even when snapshot totals are provided', () => {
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
            investmentId: 'o1',
            bucketId: 'b1',
            bucketName: 'Bucket One',
            createdAt: now,
            status: 'RUNNING',
          },
          {
            investedUsd: '50.00',
            valueUsd: '40.00',
            pnlUsd: '-10.00',
            pnlPct: '-20.00',
            investmentId: 'o2',
            bucketId: 'b2',
            bucketName: 'Bucket Two',
            createdAt: now,
            status: 'RUNNING',
          },
        ]}
        intentsAccountId="demo.near"
        pnlSummary={{
          costBasisUsd: '250.00',
          valueUsd: '300.00',
          pnlUsd: '50.00',
          pnlPct: '20.00',
        }}
      />,
    )

    screen.getByText('$150.00')
    screen.getByText('$160.00')
    screen.getByText('+$10.00')
    screen.getByText('+6.67%')
    expect(screen.queryByText('$250.00')).toBeNull()
    expect(screen.queryByText('$300.00')).toBeNull()
  })

  it('uses running mark value and closed execution value for total value', () => {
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
            investmentId: 'o1',
            bucketId: 'b1',
            bucketName: 'Bucket One',
            createdAt: now,
            status: 'RUNNING',
          },
          {
            investedUsd: '80.00',
            valueUsd: '70.00',
            pnlUsd: '-10.00',
            pnlPct: '-12.50',
            investmentId: 'o2',
            bucketId: 'b2',
            bucketName: 'Bucket Two',
            createdAt: now,
            status: 'CLOSED',
          },
          {
            investedUsd: '0.00',
            valueUsd: '999.00',
            pnlUsd: '0.00',
            pnlPct: '0.00',
            investmentId: 'o3',
            bucketId: 'b3',
            bucketName: 'Bucket Three',
            createdAt: now,
            status: 'OPEN',
          },
        ]}
        intentsAccountId="demo.near"
      />,
    )

    screen.getByText('$180.00')
    screen.getByText('$190.00')
    screen.getByText('+$10.00')
    screen.getByText('+5.56%')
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
            investmentId: 'o1',
            bucketId: 'b1',
            bucketName: 'Bucket One',
            createdAt: old,
            status: 'RUNNING',
          },
          {
            investedUsd: '100.00',
            valueUsd: '120.00',
            pnlUsd: '20.00',
            pnlPct: '20.00',
            investmentId: 'o2',
            bucketId: 'b2',
            bucketName: 'Bucket Two',
            createdAt: now,
            status: 'RUNNING',
          },
        ]}
        intentsAccountId="demo.near"
      />,
    )

    // Only the newer investment has benchmark series coverage; we should still
    // show the benchmark comparison (and not fall back to "—" for the entire section).
    screen.getAllByText('+19.09%')
  })

  it('shows benchmark comparisons when investments are closed', () => {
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
            investmentId: 'o1',
            bucketId: 'b1',
            bucketName: 'Bucket One',
            createdAt: dayBefore,
            status: 'CLOSED',
            closeAt: now,
          },
        ]}
        intentsAccountId="demo.near"
      />,
    )

    screen.getByText('VS Benchmark')
    expect(screen.getAllByText('-10.00%')).toHaveLength(3)
  })

  it('uses current time for running benchmark comparisons', () => {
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
            { t: now, valueUsd: 111 },
          ],
          gold: [
            { t: dayBefore, valueUsd: 100 },
            { t: now, valueUsd: 96 },
          ],
        }}
        investments={[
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
        ]}
        intentsAccountId="demo.near"
      />,
    )

    screen.getByText('VS Benchmark')
    screen.getByText('-12.00%')
    screen.getByText('+7.00%')
    screen.getByText('+22.00%')
  })

  it('uses previous daily point for same-day closed benchmark windows', () => {
    const dayBefore = new Date('2026-02-18T00:00:00Z')
    const sameDay = new Date('2026-02-19T00:00:00Z')
    const opened = new Date('2026-02-19T04:48:48Z')
    const closed = new Date('2026-02-19T05:10:30Z')

    renderWithRouter(
      <PnLDashboard
        benchmarks={{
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
        }}
        investments={[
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
        ]}
        intentsAccountId="demo.near"
      />,
    )

    screen.getByText('VS Benchmark')
    screen.getByText('-1.00%')
    screen.getByText('0.00%')
    screen.getByText('+2.00%')
  })

  it('keeps benchmarks investment-first even when snapshot totals are larger', () => {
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
            investmentId: 'o1',
            bucketId: 'b1',
            bucketName: 'Bucket One',
            createdAt: dayBefore,
            status: 'RUNNING',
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

    screen.getByText('VS Benchmark')
    expect(screen.queryByText('—')).toBeNull()
    expect(screen.getAllByText('+20.00%').length).toBeGreaterThan(0)
  })

  it('enables close action for OPEN investments', () => {
    const now = new Date('2026-02-02T00:00:00Z')
    const onCloseInvestment = vi.fn()

    renderWithRouter(
      <PnLDashboard
        benchmarks={{ btc: [], sp500: [], gold: [] }}
        investments={[
          {
            investedUsd: '0.00',
            valueUsd: '0.00',
            pnlUsd: '0.00',
            pnlPct: '0.00',
            investmentId: 'o1',
            bucketId: 'b1',
            bucketName: 'Bucket One',
            createdAt: now,
            status: 'OPEN',
          },
        ]}
        intentsAccountId="demo.near"
        onCloseInvestment={onCloseInvestment}
      />,
    )

    const closeButton = screen.getByRole('button', {
      name: 'Close Bucket One position',
    })
    expect((closeButton as HTMLButtonElement).disabled).toBe(false)

    fireEvent.click(closeButton)
    expect(onCloseInvestment).toHaveBeenCalledTimes(1)
  })

  it('renders VIEW and CLOSE actions for investment rows', () => {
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
            investmentId: 'o1',
            bucketId: 'b1',
            bucketName: 'Bucket One',
            createdAt: now,
            status: 'RUNNING',
          },
        ]}
        intentsAccountId="demo.near"
        onCloseInvestment={() => {}}
      />,
    )

    const viewLink = screen.getByRole('link', { name: 'VIEW' })
    expect(viewLink.getAttribute('href')).toBe('/portfolio/investments/o1')
    screen.getByText('CLOSE')
  })

  it('toggles bucket detail in investments table', () => {
    const now = new Date('2026-02-02T00:00:00Z')
    const bucketId = 'bucket-alpha-1234567890'
    const bucketCompositionById = new Map([
      [
        bucketId,
        [
          {
            symbol: 'BTC',
            icon: 'https://example.com/btc.png',
          },
          {
            symbol: 'ETH',
            icon: 'https://example.com/eth.png',
          },
        ],
      ],
    ])

    renderWithRouter(
      <PnLDashboard
        benchmarks={{ btc: [], sp500: [], gold: [] }}
        investments={[
          {
            investedUsd: '100.00',
            valueUsd: '120.00',
            pnlUsd: '20.00',
            pnlPct: '20.00',
            investmentId: 'o1',
            bucketId,
            bucketName: 'Bucket One',
            createdAt: now,
            status: 'RUNNING',
          },
        ]}
        bucketCompositionById={bucketCompositionById}
        intentsAccountId="demo.near"
        onCloseInvestment={() => {}}
      />,
    )

    expect(screen.queryByAltText('BTC token')).toBeNull()
    expect(screen.queryByAltText('ETH token')).toBeNull()
    fireEvent.click(
      screen.getByRole('button', { name: 'Toggle bucket detail' }),
    )
    screen.getByAltText('BTC token')
    screen.getByAltText('ETH token')
  })

  it('keeps close action disabled for CLOSED investments', () => {
    const now = new Date('2026-02-02T00:00:00Z')
    const onCloseInvestment = vi.fn()

    renderWithRouter(
      <PnLDashboard
        benchmarks={{ btc: [], sp500: [], gold: [] }}
        investments={[
          {
            investedUsd: '100.00',
            valueUsd: '120.00',
            pnlUsd: '20.00',
            pnlPct: '20.00',
            investmentId: 'o1',
            bucketId: 'b1',
            bucketName: 'Bucket One',
            createdAt: now,
            status: 'CLOSED',
          },
        ]}
        intentsAccountId="demo.near"
        onCloseInvestment={onCloseInvestment}
      />,
    )

    const closeButton = screen.getByRole('button', {
      name: 'Close Bucket One position',
    })
    expect((closeButton as HTMLButtonElement).disabled).toBe(true)
  })
})
