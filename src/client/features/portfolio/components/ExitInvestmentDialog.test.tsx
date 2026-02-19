import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ExitInvestmentDialog } from './ExitInvestmentDialog'

import type { InvestmentRow } from '@/shared/domain/types'
import { formatShortId } from '@/shared/format'

function buildInvestment(overrides?: Partial<InvestmentRow>): InvestmentRow {
  return {
    investmentId: 'investment-1234567890',
    bucketId: 'bucket-1',
    bucketName: 'Test Bucket',
    createdAt: new Date('2026-02-01T00:00:00Z'),
    investedUsd: '100.00',
    valueUsd: '120.00',
    pnlUsd: '20.00',
    pnlPct: '20.00',
    status: 'RUNNING',
    ...overrides,
  }
}

describe('ExitInvestmentDialog', () => {
  afterEach(() => {
    cleanup()
  })

  it('does not render content when investment is null', () => {
    render(
      <ExitInvestmentDialog
        investment={null}
        onClose={() => {}}
        symbolOptions={[{ symbol: 'USDC' }, { symbol: 'USDT' }]}
      />,
    )

    expect(screen.queryByText('EXIT POSITION')).toBeNull()
  })

  it('renders investment details and confirms with default symbol', () => {
    const onConfirm = vi.fn()
    const investment = buildInvestment({
      bucketName: 'Left Curve',
      investmentId: 'abcdef1234567890',
    })

    render(
      <ExitInvestmentDialog
        investment={investment}
        onClose={() => {}}
        onConfirm={onConfirm}
        symbolOptions={[{ symbol: 'USDC' }, { symbol: 'USDT' }]}
      />,
    )

    screen.getByText('EXIT POSITION')
    screen.getByText('Left Curve')
    screen.getByText(formatShortId(investment.investmentId))
    screen.getByText(
      'Small legs that cannot be quoted may be skipped during exit. Remaining dust stays in Intents.',
    )

    const confirm = screen.getByRole('button', { name: 'EXIT TO USDC' })
    fireEvent.click(confirm)

    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onConfirm).toHaveBeenCalledWith({
      intent: 'EXIT',
      investment,
      exitToSymbol: 'USDC',
    })
  })

  it('allows switching to USDT and confirms with the selected symbol', () => {
    const onConfirm = vi.fn()
    const investment = buildInvestment()

    render(
      <ExitInvestmentDialog
        investment={investment}
        onClose={() => {}}
        onConfirm={onConfirm}
        symbolOptions={[{ symbol: 'USDC' }, { symbol: 'USDT' }]}
      />,
    )

    fireEvent.click(screen.getByTestId('exit-investment-symbol-USDT'))
    screen.getByRole('button', { name: 'EXIT TO USDT' })

    fireEvent.click(screen.getByRole('button', { name: 'EXIT TO USDT' }))
    expect(onConfirm).toHaveBeenCalledWith({
      intent: 'EXIT',
      investment,
      exitToSymbol: 'USDT',
    })
  })

  it('shows close mode for OPEN investments and confirms close action', () => {
    const onConfirm = vi.fn()
    const investment = buildInvestment({ status: 'OPEN' })

    render(
      <ExitInvestmentDialog
        investment={investment}
        onClose={() => {}}
        onConfirm={onConfirm}
        symbolOptions={[]}
      />,
    )

    screen.getByRole('heading', { name: 'CLOSE INVESTMENT' })
    expect(screen.queryByTestId('exit-investment-symbol')).toBeNull()

    const confirm = screen.getByRole('button', { name: 'CLOSE INVESTMENT' })
    expect((confirm as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(confirm)

    expect(onConfirm).toHaveBeenCalledWith({
      intent: 'CLOSE_OPEN',
      investment,
    })
  })

  it('shows a placeholder and disables confirm when no symbols are available', () => {
    render(
      <ExitInvestmentDialog
        investment={buildInvestment()}
        onClose={() => {}}
        symbolOptions={[]}
      />,
    )

    const placeholder = screen.getByTestId('exit-investment-symbol')
    expect(placeholder.textContent).toContain('No tokens available')

    const confirm = screen.getByRole('button', { name: 'EXIT TO USDC' })
    expect((confirm as HTMLButtonElement).disabled).toBe(true)
  })

  it('disables confirm and shows a reason when provided', () => {
    render(
      <ExitInvestmentDialog
        investment={buildInvestment()}
        onClose={() => {}}
        symbolOptions={[{ symbol: 'USDC' }]}
        confirmDisabledReason="Loading investment details…"
      />,
    )

    screen.getByText('Loading investment details…')

    const confirm = screen.getByRole('button', { name: 'EXIT TO USDC' })
    expect((confirm as HTMLButtonElement).disabled).toBe(true)
  })

  it('prevents closing via escape while submitting', () => {
    const onClose = vi.fn()

    render(
      <ExitInvestmentDialog
        investment={buildInvestment()}
        onClose={onClose}
        symbolOptions={[{ symbol: 'USDC' }]}
        isSubmitting={true}
      />,
    )

    const close = screen.getByRole('button', { name: '✕' })
    const cancel = screen.getByRole('button', { name: 'CANCEL' })
    expect((close as HTMLButtonElement).disabled).toBe(true)
    expect((cancel as HTMLButtonElement).disabled).toBe(true)

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(0)
  })

  it('resets the selected symbol when switching investments', () => {
    const onConfirm = vi.fn()
    const investmentA = buildInvestment({ investmentId: 'a-1234567890' })
    const investmentB = buildInvestment({ investmentId: 'b-1234567890' })

    const { rerender } = render(
      <ExitInvestmentDialog
        investment={investmentA}
        onClose={() => {}}
        onConfirm={onConfirm}
        symbolOptions={[{ symbol: 'USDC' }, { symbol: 'USDT' }]}
      />,
    )

    fireEvent.click(screen.getByTestId('exit-investment-symbol-USDT'))
    screen.getByRole('button', { name: 'EXIT TO USDT' })

    rerender(
      <ExitInvestmentDialog
        investment={investmentB}
        onClose={() => {}}
        onConfirm={onConfirm}
        symbolOptions={[{ symbol: 'USDC' }, { symbol: 'USDT' }]}
      />,
    )

    screen.getByRole('button', { name: 'EXIT TO USDC' })
  })

  it('falls back to an available symbol when default is unavailable', () => {
    const investment = buildInvestment()

    render(
      <ExitInvestmentDialog
        investment={investment}
        onClose={() => {}}
        symbolOptions={[{ symbol: 'USDC' }]}
        defaultExitToSymbol="USDT"
      />,
    )

    screen.getByRole('button', { name: 'EXIT TO USDC' })
  })
})
