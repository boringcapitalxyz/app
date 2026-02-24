import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ExitInvestmentDialog } from './ExitInvestmentDialog'

import type { InvestmentRow, QuotePreview } from '@/shared/domain/types'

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

function buildExitQuotePreview(
  overrides?: Partial<QuotePreview>,
): QuotePreview {
  return {
    bucketId: 'bucket-1',
    fundingTokenId: 'nep141:usdt.tether-token.near',
    fundingToken: { symbol: 'USDT' },
    kind: 'EXIT',
    spendAmount: 'ALL',
    slippageBps: 50,
    disclaimer: 'Exit quote via 1Click.',
    legs: [
      {
        assetId: 'nep141:eth.omft.near',
        weightBps: 3000,
        spendAmount: '0.001',
        spendAmountUsd: '3.63',
        estimatedOutAmount: '3637989',
        estimatedOutAmountFormatted: '3.637989',
        estimatedOutAmountUsd: '3.63',
        minOutAmount: '3600000',
        token: { symbol: 'ETH' },
      },
    ],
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
    screen.getByText('abcdef...567890')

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

  it('renders live quote preview and explicit skipped legs', () => {
    render(
      <ExitInvestmentDialog
        investment={buildInvestment()}
        onClose={() => {}}
        symbolOptions={[{ symbol: 'USDC' }, { symbol: 'USDT' }]}
        exitQuotePreview={buildExitQuotePreview()}
        skippedLegs={[
          {
            assetId: 'nep141:btc.omft.near',
            symbol: 'BTC',
            icon: 'https://example.com/btc.png',
            amountBase: '5570',
            weightBps: 3000,
            reason: 'TOO_SMALL_OR_UNROUTABLE',
          },
        ]}
      />,
    )

    screen.getByText('QUOTE PREVIEW')
    screen.getByText('SKIPPED LEGS (DUST STAYS IN INTENTS)')
    screen.getByText('BTC')
    expect(
      document.querySelector('img[src="https://example.com/btc.png"]'),
    ).not.toBeNull()
    screen.getByText('base: 5570')
    screen.getByText('Amount too low or unroutable on current bridge routes.')
  })

  it('falls back to identifier in skipped legs when symbol is missing', () => {
    render(
      <ExitInvestmentDialog
        investment={buildInvestment()}
        onClose={() => {}}
        symbolOptions={[{ symbol: 'USDC' }, { symbol: 'USDT' }]}
        exitQuotePreview={buildExitQuotePreview()}
        skippedLegs={[
          {
            assetId: 'nep141:sol.omft.near',
            symbol: '   ',
            amountBase: '1200',
            weightBps: 2000,
            reason: 'TOO_SMALL_OR_UNROUTABLE',
          },
        ]}
      />,
    )

    screen.getByTitle('nep141:sol.omft.near')
  })

  it('renders a loading state while quote preview is fetching', () => {
    render(
      <ExitInvestmentDialog
        investment={buildInvestment()}
        onClose={() => {}}
        symbolOptions={[{ symbol: 'USDC' }, { symbol: 'USDT' }]}
        isQuoteLoading={true}
      />,
    )

    screen.getByText('Loading exit quote…')
  })

  it('calls onExitToSymbolChange on initialization and tab switch', () => {
    const onExitToSymbolChange = vi.fn()
    render(
      <ExitInvestmentDialog
        investment={buildInvestment()}
        onClose={() => {}}
        symbolOptions={[{ symbol: 'USDC' }, { symbol: 'USDT' }]}
        onExitToSymbolChange={onExitToSymbolChange}
      />,
    )

    expect(onExitToSymbolChange).toHaveBeenCalledWith('USDC')
    fireEvent.click(screen.getByTestId('exit-investment-symbol-USDT'))
    expect(onExitToSymbolChange).toHaveBeenLastCalledWith('USDT')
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
