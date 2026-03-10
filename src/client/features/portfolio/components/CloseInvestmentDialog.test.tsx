import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { CloseInvestmentDialog } from './CloseInvestmentDialog'

import type { InvestmentRow, QuotePreview } from '@/shared/domain/types'
import { createClientAppError } from '@/client/integrations/trpc/appError'
import { presentAppError } from '@/client/ui/state/errorPresenter'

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

function buildCloseQuotePreview(
  overrides?: Partial<QuotePreview>,
): QuotePreview {
  return {
    bucketId: 'bucket-1',
    fundingTokenId: 'nep141:usdt.tether-token.near',
    fundingToken: { symbol: 'USDT' },
    kind: 'EXIT',
    spendAmount: 'ALL',
    slippageBps: 50,
    disclaimer: 'Close quote via 1Click.',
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

describe('CloseInvestmentDialog', () => {
  afterEach(() => {
    cleanup()
  })

  it('does not render content when investment is null', () => {
    render(
      <CloseInvestmentDialog
        investment={null}
        onClose={() => {}}
        symbolOptions={[{ symbol: 'USDC' }, { symbol: 'USDT' }]}
      />,
    )

    expect(screen.queryByText('CLOSE POSITION')).toBeNull()
  })

  it('renders investment details and confirms with default symbol', () => {
    const onConfirm = vi.fn()
    const investment = buildInvestment({
      bucketName: 'Left Curve',
      investmentId: 'abcdef1234567890',
    })

    render(
      <CloseInvestmentDialog
        investment={investment}
        onClose={() => {}}
        onConfirm={onConfirm}
        symbolOptions={[{ symbol: 'USDC' }, { symbol: 'USDT' }]}
      />,
    )

    screen.getByText('CLOSE POSITION')
    screen.getByText('Left Curve')
    screen.getByText('abcdef...567890')

    const confirm = screen.getByRole('button', { name: 'CLOSE TO USDC' })
    fireEvent.click(confirm)

    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onConfirm).toHaveBeenCalledWith({
      intent: 'EXIT',
      investment,
      closeToSymbol: 'USDC',
    })
  })

  it('allows switching to USDT and confirms with the selected symbol', () => {
    const onConfirm = vi.fn()
    const investment = buildInvestment()

    render(
      <CloseInvestmentDialog
        investment={investment}
        onClose={() => {}}
        onConfirm={onConfirm}
        symbolOptions={[{ symbol: 'USDC' }, { symbol: 'USDT' }]}
      />,
    )

    fireEvent.click(screen.getByTestId('close-investment-symbol-USDT'))
    screen.getByRole('button', { name: 'CLOSE TO USDT' })

    fireEvent.click(screen.getByRole('button', { name: 'CLOSE TO USDT' }))
    expect(onConfirm).toHaveBeenCalledWith({
      intent: 'EXIT',
      investment,
      closeToSymbol: 'USDT',
    })
  })

  it('renders live quote preview and explicit skipped legs', () => {
    render(
      <CloseInvestmentDialog
        investment={buildInvestment()}
        onClose={() => {}}
        symbolOptions={[{ symbol: 'USDC' }, { symbol: 'USDT' }]}
        closeQuotePreview={buildCloseQuotePreview()}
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
    fireEvent.click(screen.getByText('advance'))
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
      <CloseInvestmentDialog
        investment={buildInvestment()}
        onClose={() => {}}
        symbolOptions={[{ symbol: 'USDC' }, { symbol: 'USDT' }]}
        closeQuotePreview={buildCloseQuotePreview()}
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
      <CloseInvestmentDialog
        investment={buildInvestment()}
        onClose={() => {}}
        symbolOptions={[{ symbol: 'USDC' }, { symbol: 'USDT' }]}
        isQuoteLoading={true}
      />,
    )

    screen.getByText('Loading close quote…')
  })

  it('keeps the quote visible while a refresh is in flight', () => {
    render(
      <CloseInvestmentDialog
        investment={buildInvestment()}
        onClose={() => {}}
        symbolOptions={[{ symbol: 'USDC' }, { symbol: 'USDT' }]}
        closeQuotePreview={buildCloseQuotePreview()}
        isQuoteLoading={true}
      />,
    )

    screen.getByText('QUOTE PREVIEW')
    expect(screen.queryByText('Loading close quote…')).toBeNull()
  })

  it('renders structured quote errors', () => {
    render(
      <CloseInvestmentDialog
        investment={buildInvestment()}
        onClose={() => {}}
        symbolOptions={[{ symbol: 'USDC' }, { symbol: 'USDT' }]}
        quoteError={presentAppError(
          createClientAppError({
            domain: 'QUOTE',
            reason: 'UPSTREAM_UNAVAILABLE',
            debug: {
              requestId: 'req-close-quote-1',
              retryable: true,
            },
          }),
        )}
      />,
    )

    screen.getByText('Quote service is temporarily unavailable.')
    screen.getByText('You can retry this request.')
    screen.getByText('Request: req-close-quote-1')
  })

  it('renders structured close eligibility errors', () => {
    render(
      <CloseInvestmentDialog
        investment={buildInvestment()}
        onClose={() => {}}
        symbolOptions={[{ symbol: 'USDC' }, { symbol: 'USDT' }]}
        error={{
          kind: 'error',
          error: presentAppError(
            createClientAppError({
              domain: 'ORDER',
              reason: 'PUBLISH_NETWORK_ERROR',
              debug: {
                requestId: 'req-close-1',
                retryable: true,
              },
            }),
          ),
        }}
      />,
    )

    screen.getByText('Publishing failed. Try again.')
    screen.getByText('You can retry this request.')
    screen.getByText('Request: req-close-1')
  })

  it('calls onCloseToSymbolChange on initialization and tab switch', () => {
    const onCloseToSymbolChange = vi.fn()
    render(
      <CloseInvestmentDialog
        investment={buildInvestment()}
        onClose={() => {}}
        symbolOptions={[{ symbol: 'USDC' }, { symbol: 'USDT' }]}
        onCloseToSymbolChange={onCloseToSymbolChange}
      />,
    )

    expect(onCloseToSymbolChange).toHaveBeenCalledWith('USDC')
    fireEvent.click(screen.getByTestId('close-investment-symbol-USDT'))
    expect(onCloseToSymbolChange).toHaveBeenLastCalledWith('USDT')
  })

  it('shows close mode for OPEN investments and confirms close action', () => {
    const onConfirm = vi.fn()
    const investment = buildInvestment({ status: 'OPEN' })

    render(
      <CloseInvestmentDialog
        investment={investment}
        onClose={() => {}}
        onConfirm={onConfirm}
        symbolOptions={[]}
      />,
    )

    screen.getByRole('heading', { name: 'CLOSE INVESTMENT' })
    expect(screen.queryByTestId('close-investment-symbol')).toBeNull()
    screen.getByText(/keeps it in your investment history/i)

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
      <CloseInvestmentDialog
        investment={buildInvestment()}
        onClose={() => {}}
        symbolOptions={[]}
      />,
    )

    const placeholder = screen.getByTestId('close-investment-symbol')
    expect(placeholder.textContent).toContain('No tokens available')

    const confirm = screen.getByRole('button', { name: 'CLOSE TO USDC' })
    expect((confirm as HTMLButtonElement).disabled).toBe(true)
  })

  it('disables confirm and shows a reason when provided', () => {
    render(
      <CloseInvestmentDialog
        investment={buildInvestment()}
        onClose={() => {}}
        symbolOptions={[{ symbol: 'USDC' }]}
        confirmDisabledIssue={{
          kind: 'notice',
          code: 'DETAILS_LOADING',
          message: 'Loading investment details…',
        }}
      />,
    )

    screen.getByText('Loading investment details…')

    const confirm = screen.getByRole('button', { name: 'CLOSE TO USDC' })
    expect((confirm as HTMLButtonElement).disabled).toBe(true)
  })

  it('prevents closing via escape while submitting', () => {
    const onClose = vi.fn()

    render(
      <CloseInvestmentDialog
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
      <CloseInvestmentDialog
        investment={investmentA}
        onClose={() => {}}
        onConfirm={onConfirm}
        symbolOptions={[{ symbol: 'USDC' }, { symbol: 'USDT' }]}
      />,
    )

    fireEvent.click(screen.getByTestId('close-investment-symbol-USDT'))
    screen.getByRole('button', { name: 'CLOSE TO USDT' })

    rerender(
      <CloseInvestmentDialog
        investment={investmentB}
        onClose={() => {}}
        onConfirm={onConfirm}
        symbolOptions={[{ symbol: 'USDC' }, { symbol: 'USDT' }]}
      />,
    )

    screen.getByRole('button', { name: 'CLOSE TO USDC' })
  })

  it('falls back to an available symbol when default is unavailable', () => {
    const investment = buildInvestment()

    render(
      <CloseInvestmentDialog
        investment={investment}
        onClose={() => {}}
        symbolOptions={[{ symbol: 'USDC' }]}
        defaultCloseToSymbol="USDT"
      />,
    )

    screen.getByRole('button', { name: 'CLOSE TO USDC' })
  })

  it('renders inline execution status and locks dismiss while tracking', () => {
    const onClose = vi.fn()

    render(
      <CloseInvestmentDialog
        investment={buildInvestment()}
        onClose={onClose}
        symbolOptions={[{ symbol: 'USDC' }]}
        execution={{
          phase: 'TRACKING',
          orderId: 'order-1',
          status: 'PROCESSING',
        }}
      />,
    )

    screen.getByText('Execution in progress…')
    const close = screen.getByRole('button', { name: '✕' })
    expect((close as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByRole('button', { name: 'CLOSE TO USDC' })).toBeNull()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(0)
  })

  it('allows closing execution dialog once status is terminal', () => {
    const onClose = vi.fn()

    render(
      <CloseInvestmentDialog
        investment={buildInvestment()}
        onClose={onClose}
        symbolOptions={[{ symbol: 'USDC' }]}
        execution={{
          phase: 'TERMINAL',
          orderId: 'order-1',
          status: 'SUCCESS',
        }}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'CLOSE' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
