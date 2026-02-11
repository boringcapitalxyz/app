import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Address } from './Address'

const copyToClipboardMock = vi.fn()

vi.mock('@/client/ui/lib/clipboard', () => ({
  copyToClipboard: (value: string) => copyToClipboardMock(value),
}))

describe('Address', () => {
  afterEach(() => {
    vi.clearAllMocks()
    vi.useRealTimers()
  })

  it('renders a shortened address without copy button by default', () => {
    render(<Address address="0x1234567890abcdef1234567890abcdef12345678" />)

    screen.getByText('0x12...5678')
    expect(screen.queryByRole('button', { name: 'COPY' })).toBeNull()
  })

  it('copies using copyValue override and resets to idle state', async () => {
    vi.useFakeTimers()
    copyToClipboardMock.mockResolvedValue(true)

    render(
      <Address
        address="alice.near"
        copyable
        copyValue="0xabc123"
        copyResetMs={500}
      />,
    )

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'COPY' }))
      await Promise.resolve()
    })

    expect(copyToClipboardMock).toHaveBeenCalledWith('0xabc123')
    screen.getByRole('button', { name: 'COPIED' })

    act(() => {
      vi.advanceTimersByTime(500)
    })

    screen.getByRole('button', { name: 'COPY' })
  })

  it('shows failed state when clipboard copy fails', async () => {
    vi.useFakeTimers()
    copyToClipboardMock.mockResolvedValue(false)

    render(<Address address="alice.near" copyable copyResetMs={400} />)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'COPY' }))
      await Promise.resolve()
    })

    screen.getByRole('button', { name: 'FAILED' })

    act(() => {
      vi.advanceTimersByTime(400)
    })

    screen.getByRole('button', { name: 'COPY' })
  })
})
