import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { QuotePreview } from './QuotePreview'

import type { QuotePreview as QuotePreviewType } from '@/shared/domain/types'
import type { RebalancePreviewResult } from '@/server/services/orderLifecycle'

function buildPreview(overrides?: Partial<QuotePreviewType>): QuotePreviewType {
  return {
    bucketId: 'bucket-1',
    fundingTokenId: 'usdc.near',
    kind: 'INVEST',
    spendAmount: '30',
    slippageBps: 50,
    legs: [
      {
        assetId: 'nep141:btc.omft.near',
        weightBps: 7000,
        spendAmount: '21',
        spendAmountUsd: '21',
        estimatedOutAmountFormatted: '20',
        estimatedOutAmountUsd: '20',
      },
      {
        assetId: 'nep141:eth.omft.near',
        weightBps: 3000,
        spendAmount: '9',
        spendAmountUsd: '9',
        estimatedOutAmountFormatted: '8',
        estimatedOutAmountUsd: '8',
      },
    ],
    disclaimer: 'USD values are display-only.',
    ...overrides,
  }
}

function buildRebalanceContext(
  overrides?: Partial<RebalancePreviewResult>,
): RebalancePreviewResult {
  return {
    kind: 'REBALANCE',
    quotePreview: buildPreview({
      kind: 'REBALANCE',
      fundingTokenId: 'nep141:btc.omft.near',
      fundingToken: { symbol: 'BTC' },
      spendAmount: '4',
      legs: [
        {
          assetId: 'nep141:eth.omft.near',
          originAssetId: 'nep141:btc.omft.near',
          weightBps: 10_000,
          spendAmount: '4',
          spendAmountUsd: '4',
          estimatedOutAmountFormatted: '6',
          estimatedOutAmountUsd: '6',
          minOutAmount: '5500000000000000000',
          minOutAmountFormatted: '5.5',
          token: { symbol: 'ETH' },
          originToken: { symbol: 'BTC' },
        },
      ],
    }),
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
        plannedValueUsd: 4,
      },
    ],
    skippedLegs: [],
    skippedLegCount: 0,
    totalPortfolioValueUsd: 80,
    totalDriftUsd: 20,
    totalDriftAddressedUsd: 10,
    residualDriftUsd: 10,
    ...overrides,
  }
}

describe('QuotePreview', () => {
  afterEach(() => {
    cleanup()
  })

  it('shows estimated total fees when usd values are present', () => {
    render(<QuotePreview preview={buildPreview()} />)

    screen.getByText('Funding')
    screen.getByText('Spend')
    screen.getByText('Leg allocations (EXACT_INPUT)')
    screen.getByText(/est\. fees/i)
    screen.getByText('$2.00')
  })

  it('renders a placeholder when usd values are missing', () => {
    render(
      <QuotePreview
        preview={buildPreview({
          legs: [{ assetId: 'near', weightBps: 10_000, spendAmount: '1' }],
        })}
      />,
    )

    screen.getByText(/est\. fees/i)
    expect(screen.getAllByText('—').length).toBe(2)
  })

  it('uses close labels for exit quotes', () => {
    render(
      <QuotePreview
        preview={buildPreview({
          kind: 'EXIT',
          spendAmount: 'ALL',
          fundingTokenId: 'nep141:usdt.tether-token.near',
          fundingToken: { symbol: 'USDT' },
          legs: [
            {
              assetId: 'nep141:btc.omft.near',
              weightBps: 10_000,
              spendAmount: '2',
              spendAmountUsd: '2',
              estimatedOutAmountFormatted: '3',
              estimatedOutAmountUsd: '3',
              token: { symbol: 'BTC' },
            },
          ],
        })}
      />,
    )

    screen.getByText('Receive token')
    screen.getByText('Sell')
    screen.getByText('Leg closes (EXACT_INPUT)')
    expect(screen.getAllByText('3').length).toBe(2)
    screen.getByText('BTC')
    expect(screen.getAllByText('USDT').length).toBe(2)
    screen.getByText('→')
    screen.getByText('rate: 1 BTC = 1.5 USDT')
  })

  it('renders rebalance as an integrated review when context is provided', () => {
    const rebalanceContext = buildRebalanceContext()

    render(
      <QuotePreview
        preview={rebalanceContext.quotePreview!}
        rebalanceContext={rebalanceContext}
      />,
    )

    screen.getByText('REBALANCE REVIEW')
    screen.getByText('ASSET CHANGES')
    screen.getByText('ROUTES')
    screen.getByText('Portfolio value')
    screen.getByText('Total drift')
    screen.getByText('Addressed')
    screen.getByText('Residual')
    screen.getByText('SELL $10.00')
    screen.getByText('BUY $10.00')
    const sellDelta = screen.getByText('-12.50%')
    const buyDelta = screen.getByText('+12.50%')
    screen.getByText('planned $4.00')
    screen.getByText('min 5.5 ETH')
    screen.getByText('1 BTC = 1.5 ETH')
    expect(sellDelta.className).toContain('text-red-700')
    expect(buyDelta.className).toContain('text-green-700')
    expect(screen.queryByText('Representative funding')).toBeNull()
    expect(screen.queryByText('Representative spend')).toBeNull()
  })

  it('renders invest leg flow as amount token to amount token with price', () => {
    render(
      <QuotePreview
        preview={buildPreview({
          fundingTokenId: 'usdc.near',
          fundingToken: { symbol: 'USDC' },
          legs: [
            {
              assetId: 'nep141:eth.omft.near',
              weightBps: 10_000,
              spendAmount: '5',
              spendAmountUsd: '5',
              estimatedOutAmountFormatted: '2.5',
              estimatedOutAmountUsd: '2.5',
              token: { symbol: 'ETH' },
            },
          ],
        })}
      />,
    )

    screen.getByText('Leg allocations (EXACT_INPUT)')
    expect(screen.getAllByText('USDC').length).toBe(2)
    screen.getByText('ETH')
    screen.getByText('rate: 1 USDC = 0.5 ETH')
  })

  it('renders a price placeholder when leg price cannot be computed', () => {
    render(
      <QuotePreview
        preview={buildPreview({
          fundingTokenId: 'usdc.near',
          fundingToken: { symbol: 'USDC' },
          legs: [
            {
              assetId: 'nep141:eth.omft.near',
              weightBps: 10_000,
              spendAmount: '5',
              spendAmountUsd: '5',
              token: { symbol: 'ETH' },
            },
          ],
        })}
      />,
    )

    screen.getByText('rate: unavailable')
  })

  it('renders icon + symbol when token metadata is present', () => {
    render(
      <QuotePreview
        preview={buildPreview({
          fundingToken: {
            symbol: 'USDT',
            icon: 'https://example.com/usdt.png',
          },
          legs: [
            {
              assetId: 'nep141:btc.omft.near',
              weightBps: 10_000,
              spendAmount: '1',
              token: {
                symbol: 'BTC',
                icon: 'https://example.com/btc.png',
              },
            },
          ],
        })}
      />,
    )

    expect(screen.getAllByText('USDT').length).toBe(2)
    screen.getByText('BTC')
    expect(
      document.querySelector('img[src="https://example.com/usdt.png"]'),
    ).not.toBeNull()
    expect(
      document.querySelector('img[src="https://example.com/btc.png"]'),
    ).not.toBeNull()
  })

  it('falls back to identifier when a leg symbol is blank', () => {
    render(
      <QuotePreview
        preview={buildPreview({
          legs: [
            {
              assetId: 'nep141:near',
              weightBps: 10_000,
              spendAmount: '1',
              token: { symbol: '   ' },
            },
          ],
        })}
      />,
    )

    screen.getByTitle('nep141:near')
  })

  it('removes the default exit disclaimer copy', () => {
    render(
      <QuotePreview
        preview={buildPreview({
          kind: 'EXIT',
          disclaimer: 'Exit quote via 1Click. USD values are display-only.',
        })}
      />,
    )

    expect(
      screen.queryByText('Exit quote via 1Click. USD values are display-only.'),
    ).toBeNull()
  })

  it('removes the default rebalance disclaimer copy', () => {
    render(
      <QuotePreview
        preview={buildPreview({
          kind: 'REBALANCE',
          fundingTokenId: 'nep141:btc.omft.near',
          fundingToken: { symbol: 'BTC' },
          spendAmount: '4',
          disclaimer:
            'Rebalance quote via 1Click. Representative funding token shown for compatibility only. USD values are display-only. Skipped 1 leg(s); residual drift remains.',
          legs: [
            {
              assetId: 'nep141:eth.omft.near',
              originAssetId: 'nep141:btc.omft.near',
              weightBps: 10_000,
              spendAmount: '4',
              spendAmountUsd: '4',
              estimatedOutAmountFormatted: '6',
              estimatedOutAmountUsd: '6',
              token: { symbol: 'ETH' },
              originToken: { symbol: 'BTC' },
            },
          ],
        })}
      />,
    )

    expect(
      screen.queryByText(/Rebalance quote via 1Click\. Representative funding/),
    ).toBeNull()
    expect(
      screen.queryByText('Skipped 1 leg(s); residual drift remains.'),
    ).toBeNull()
  })
})
