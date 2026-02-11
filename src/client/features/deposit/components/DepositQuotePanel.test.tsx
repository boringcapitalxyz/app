import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { DepositQuotePanel } from './DepositQuotePanel'
import type { DepositQuote } from '../types'

function buildQuote(overrides?: Partial<DepositQuote>): DepositQuote {
  return {
    isLive: true,
    correlationId: 'corr-1',
    signature: 'sig-1',
    depositType: 'INTENTS',
    originAssetId: 'usdt.sol',
    destinationAssetId: 'usdt.near',
    intentsAccountId: 'intents.test',
    refundTo: 'refund.test',
    refundType: 'INTENTS',
    depositAddress: 'addr-1',
    deadline: '2026-01-01T00:30:00.000Z',
    minAmountIn: '1',
    minAmountInFormatted: '1.00',
    amountIn: '1',
    amountInFormatted: '1.00',
    amountOut: '1',
    amountOutFormatted: '1.00',
    minAmountOut: '1',
    ...overrides,
  }
}

describe('DepositQuotePanel', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows a live relative expiry countdown', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:25:00.000Z'))

    render(
      <DepositQuotePanel
        quote={buildQuote()}
        status={null}
        onRefreshStatus={() => {}}
        isRefreshingStatus={false}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /QUOTE DETAILS\+/ }))
    screen.getByText('5 minutes left')

    act(() => {
      vi.advanceTimersByTime(1_000)
    })

    screen.getByText('4 minutes 59 seconds left')
  })

  it('auto-refreshes status for live quotes', () => {
    vi.useFakeTimers()

    const onRefreshStatus = vi.fn()

    render(
      <DepositQuotePanel
        quote={buildQuote()}
        status={null}
        onRefreshStatus={onRefreshStatus}
        isRefreshingStatus={false}
      />,
    )

    expect(onRefreshStatus).toHaveBeenCalledTimes(1)
    screen.getByText('5')

    for (let i = 0; i < 5; i += 1) {
      act(() => {
        vi.advanceTimersByTime(1_000)
      })
    }

    expect(onRefreshStatus).toHaveBeenCalledTimes(2)
  })

  it('uses an icon and disables refresh while checking', () => {
    const onRefreshStatus = vi.fn()

    const { container } = render(
      <DepositQuotePanel
        quote={buildQuote()}
        status={{ status: 'PROCESSING', updatedAt: 'now' }}
        onRefreshStatus={onRefreshStatus}
        isRefreshingStatus={true}
      />,
    )

    const button = screen.getByLabelText('Checking status')
    expect((button as HTMLButtonElement).disabled).toBe(true)

    const icon = container.querySelector('[class*="icon-[lucide--loader]"]')
    expect(icon).not.toBeNull()
  })
})
