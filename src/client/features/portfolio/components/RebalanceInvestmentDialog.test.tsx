import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { RebalanceInvestmentDialog } from './RebalanceInvestmentDialog'

import type { InvestmentRow, QuotePreview } from '@/shared/domain/types'
import type { RebalancePreviewResult } from '@/server/services/orderLifecycle'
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

function buildQuotePreview(overrides?: Partial<QuotePreview>): QuotePreview {
  return {
    bucketId: 'bucket-1',
    fundingTokenId: 'nep141:btc.omft.near',
    fundingToken: { symbol: 'BTC' },
    kind: 'REBALANCE',
    spendAmount: '0.25',
    slippageBps: 50,
    disclaimer: 'Direct swaps only. USD values are display-only.',
    legs: [
      {
        assetId: 'nep141:eth.omft.near',
        originAssetId: 'nep141:btc.omft.near',
        weightBps: 10_000,
        spendAmount: '0.25',
        spendAmountUsd: '50.00',
        estimatedOutAmountFormatted: '1',
        estimatedOutAmountUsd: '48.00',
        token: { symbol: 'ETH' },
        originToken: { symbol: 'BTC' },
      },
    ],
    ...overrides,
  }
}

function buildPreview(
  overrides?: Partial<RebalancePreviewResult>,
): RebalancePreviewResult {
  return {
    kind: 'REBALANCE',
    quotePreview: buildQuotePreview(),
    assets: [
      {
        assetId: 'nep141:btc.omft.near',
        symbol: 'BTC',
        decimals: 8,
        amountBase: '25000000',
        amountFormatted: '0.25',
        markPriceUsd: 200,
        currentValueUsd: 50,
        currentWeightBps: 6250,
        targetWeightBps: 5000,
        targetValueUsd: 40,
        driftUsd: 10,
      },
      {
        assetId: 'nep141:eth.omft.near',
        symbol: 'ETH',
        decimals: 18,
        amountBase: '500000000000000000',
        amountFormatted: '0.5',
        markPriceUsd: 60,
        currentValueUsd: 30,
        currentWeightBps: 3750,
        targetWeightBps: 5000,
        targetValueUsd: 40,
        driftUsd: -10,
      },
    ],
    proposedLegs: [
      {
        originAssetId: 'nep141:btc.omft.near',
        originSymbol: 'BTC',
        destinationAssetId: 'nep141:eth.omft.near',
        destinationSymbol: 'ETH',
        amountInBase: '25000000',
        amountInFormatted: '0.25',
        targetWeightBps: 5000,
        plannedValueUsd: 50,
      },
    ],
    skippedLegs: [
      {
        originAssetId: 'nep141:sol.omft.near',
        originSymbol: 'SOL',
        destinationAssetId: 'nep141:eth.omft.near',
        destinationSymbol: 'ETH',
        amountInBase: '1200',
        plannedValueUsd: 1.25,
        reason: 'DUST',
        message: 'Amount below minimum direct route size.',
      },
    ],
    skippedLegCount: 1,
    totalPortfolioValueUsd: 80,
    totalDriftUsd: 20,
    totalDriftAddressedUsd: 10,
    residualDriftUsd: 10,
    message: 'Dust-sized drift stays untouched.',
    ...overrides,
  }
}

describe('RebalanceInvestmentDialog', () => {
  afterEach(() => {
    cleanup()
  })

  it('does not render content when investment is null', () => {
    render(
      <RebalanceInvestmentDialog
        investment={null}
        preview={null}
        onClose={() => {}}
      />,
    )

    expect(screen.queryByText('REBALANCE POSITION')).toBeNull()
  })

  it('renders allocation summary, quote preview, skipped legs, and confirms', () => {
    const onConfirm = vi.fn()

    render(
      <RebalanceInvestmentDialog
        investment={buildInvestment({
          bucketName: 'Left Curve',
          investmentId: 'abcdef1234567890',
        })}
        preview={buildPreview()}
        onClose={() => {}}
        onConfirm={onConfirm}
      />,
    )

    screen.getByText('REBALANCE POSITION')
    screen.getByText('Left Curve')
    screen.getByText('REBALANCE REVIEW')
    expect(screen.queryByText('ALLOCATION DRIFT')).toBeNull()
    screen.getByText('Portfolio value')
    expect(screen.getAllByText('BTC').length).toBeGreaterThan(0)
    expect(screen.getAllByText('ETH').length).toBeGreaterThan(0)
    screen.getByText('Dust-sized drift stays untouched.')

    fireEvent.click(screen.getByText('skipped legs (1) / notes'))
    screen.getByText(/SOL/)
    screen.getByText('Amount below minimum direct route size.')

    fireEvent.click(screen.getByRole('button', { name: 'Confirm rebalance' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('shows a message and disables confirm when no rebalance quote is available', () => {
    render(
      <RebalanceInvestmentDialog
        investment={buildInvestment()}
        preview={buildPreview({
          quotePreview: null,
          message: 'Investment is already aligned; no rebalance needed.',
          skippedLegs: [],
          skippedLegCount: 0,
        })}
        onClose={() => {}}
      />,
    )

    screen.getByText('ALLOCATION DRIFT')
    screen.getByText('Investment is already aligned; no rebalance needed.')
    screen.getByText('skipped legs (0) / notes')
    const confirm = screen.getByRole('button', { name: 'Confirm rebalance' })
    expect((confirm as HTMLButtonElement).disabled).toBe(true)
  })

  it('renders a loading state while the preview is building', () => {
    render(
      <RebalanceInvestmentDialog
        investment={buildInvestment()}
        preview={null}
        onClose={() => {}}
        isLoading={true}
      />,
    )

    screen.getByText('Building rebalance preview…')
  })

  it('renders structured rebalance errors before execution starts', () => {
    render(
      <RebalanceInvestmentDialog
        investment={buildInvestment()}
        preview={buildPreview()}
        onClose={() => {}}
        error={presentAppError(
          createClientAppError({
            domain: 'ORDER',
            reason: 'PUBLISH_NETWORK_ERROR',
            debug: {
              requestId: 'req-rebalance-1',
              retryable: true,
            },
          }),
        )}
      />,
    )

    screen.getByText('Publishing failed. Try again.')
    screen.getByText('You can retry this request.')
    screen.getByText('Request: req-rebalance-1')
  })

  it('locks dismiss while tracking execution', () => {
    const onClose = vi.fn()

    render(
      <RebalanceInvestmentDialog
        investment={buildInvestment()}
        preview={buildPreview()}
        onClose={onClose}
        execution={{
          phase: 'TRACKING',
          orderId: 'order-1',
          status: 'PROCESSING',
        }}
      />,
    )

    screen.getByText('Execution in progress…')
    expect(
      screen.queryByRole('button', { name: 'Confirm rebalance' }),
    ).toBeNull()

    const close = screen.getByRole('button', { name: '✕' })
    expect((close as HTMLButtonElement).disabled).toBe(true)

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(0)
  })

  it('allows closing after terminal execution', () => {
    const onClose = vi.fn()

    render(
      <RebalanceInvestmentDialog
        investment={buildInvestment()}
        preview={buildPreview()}
        onClose={onClose}
        execution={{
          phase: 'TERMINAL',
          orderId: 'order-1',
          status: 'SUCCESS',
        }}
      />,
    )

    screen.getByText('Execution completed.')
    fireEvent.click(screen.getByRole('button', { name: 'CLOSE' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
