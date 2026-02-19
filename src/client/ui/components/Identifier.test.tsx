import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Identifier } from './Identifier'

const copyToClipboardMock = vi.fn()

vi.mock('@/client/ui/lib/clipboard', () => ({
  copyToClipboard: (value: string) => copyToClipboardMock(value),
}))

describe('Identifier', () => {
  afterEach(() => {
    vi.clearAllMocks()
    vi.useRealTimers()
  })

  it('renders a shortened value without copy button by default', () => {
    render(<Identifier value="investment-1234567890abcdef" />)

    screen.getByText('invest...abcdef')
    expect(screen.queryByRole('button', { name: 'COPY' })).toBeNull()
  })

  it('copies using copyValue override and resets to idle state', async () => {
    vi.useFakeTimers()
    copyToClipboardMock.mockResolvedValue(true)

    render(
      <Identifier
        value="investment-1234567890abcdef"
        copyable
        copyValue="copy-raw-value"
        copyResetMs={500}
      />,
    )

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'COPY' }))
      await Promise.resolve()
    })

    expect(copyToClipboardMock).toHaveBeenCalledWith('copy-raw-value')
    screen.getByRole('button', { name: 'COPIED' })

    act(() => {
      vi.advanceTimersByTime(500)
    })

    screen.getByRole('button', { name: 'COPY' })
  })

  it('shows failed state when clipboard copy fails', async () => {
    vi.useFakeTimers()
    copyToClipboardMock.mockResolvedValue(false)

    render(<Identifier value="investment-1234567890abcdef" copyable />)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'COPY' }))
      await Promise.resolve()
    })

    screen.getByRole('button', { name: 'FAILED' })

    act(() => {
      vi.advanceTimersByTime(1200)
    })

    screen.getByRole('button', { name: 'COPY' })
  })
})
