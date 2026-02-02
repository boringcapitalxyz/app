import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { PnLDashboard } from './PnLDashboard'

describe('PnLDashboard', () => {
  it('shows an empty state when disconnected', () => {
    render(
      <PnLDashboard
        holdings={[]}
        pnl={{
          costBasisUsd: '0.00',
          valueUsd: '0.00',
          pnlUsd: '0.00',
          pnlPct: '0.00',
        }}
        benchmarks={{ btc: [], sp500: [], gold: [] }}
        basketPnl={[]}
        intentsAccountId={null}
      />,
    )

    screen.getByText('Connect your wallet to view portfolio PnL.')
    expect(screen.queryByText('Invested')).toBeNull()
  })

  it('aggregates basket PnL rows into portfolio totals', () => {
    const now = new Date('2026-02-02T00:00:00Z')

    render(
      <PnLDashboard
        holdings={[]}
        pnl={{
          costBasisUsd: '0.00',
          valueUsd: '0.00',
          pnlUsd: '0.00',
          pnlPct: '0.00',
        }}
        benchmarks={{ btc: [], sp500: [], gold: [] }}
        basketPnl={[
          {
            basketId: 'b1',
            basketName: 'Basket One',
            orderCount: 1,
            firstBuyAt: now,
            lastBuyAt: now,
            investedUsd: '100.00',
            valueUsd: '120.00',
            pnlUsd: '20.00',
            pnlPct: '20.00',
            balanceChanged: false,
            balanceChangedTokenIds: [],
          },
          {
            basketId: 'b2',
            basketName: 'Basket Two',
            orderCount: 1,
            firstBuyAt: now,
            lastBuyAt: now,
            investedUsd: '50.00',
            valueUsd: '40.00',
            pnlUsd: '-10.00',
            pnlPct: '-20.00',
            balanceChanged: false,
            balanceChangedTokenIds: [],
          },
        ]}
        intentsAccountId="demo.near"
      />,
    )

    screen.getByText('Invested')
    screen.getByText('$150.00')
    screen.getByText('$160.00')
    screen.getByText('$10.00')
    screen.getByText('6.67%')
  })
})
