import { StrictMode } from 'react'
import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { DepositDetailsPanel } from './DepositDetailsPanel'

describe('DepositDetailsPanel', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('remains stable when deadline appears and clears across rerenders', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:25:00.000Z'))

    const baseProps = {
      canQuote: true,
      canRequestQuote: true,
      depositAddress: null,
      depositMemo: null,
      isQuoting: false,
      minimumDepositFormatted: null,
      onQuote: () => {},
      quoteErrorMessage: undefined,
    }

    const { rerender } = render(
      <StrictMode>
        <DepositDetailsPanel {...baseProps} quoteDeadline={null} />
      </StrictMode>,
    )

    expect(screen.queryByText(/Expires:/)).toBeNull()

    rerender(
      <StrictMode>
        <DepositDetailsPanel
          {...baseProps}
          quoteDeadline="2026-01-01T00:30:00.000Z"
        />
      </StrictMode>,
    )

    screen.getByText('5 minutes left')

    act(() => {
      vi.advanceTimersByTime(1_000)
    })

    screen.getByText('4 minutes 59 seconds left')

    rerender(
      <StrictMode>
        <DepositDetailsPanel {...baseProps} quoteDeadline={null} />
      </StrictMode>,
    )

    expect(screen.queryByText(/Expires:/)).toBeNull()
  })
})
