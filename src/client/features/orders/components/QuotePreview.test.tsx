import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { QuotePreview } from './QuotePreview'

import type { QuotePreview as QuotePreviewType } from '@/shared/domain/types'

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
    screen.getByText('—')
  })

  it('uses close labels for exit quotes', () => {
    render(
      <QuotePreview
        preview={buildPreview({
          kind: 'EXIT',
          spendAmount: 'ALL',
        })}
      />,
    )

    screen.getByText('Receive token')
    screen.getByText('Sell')
    screen.getByText('Leg closes (EXACT_INPUT)')
    screen.getByText('28')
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

    screen.getByText('USDT')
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
          disclaimer:
            'Exit quote via 1Click. USD values are display-only; do not use for business logic.',
        })}
      />,
    )

    expect(
      screen.queryByText(
        'Exit quote via 1Click. USD values are display-only; do not use for business logic.',
      ),
    ).toBeNull()
  })
})
