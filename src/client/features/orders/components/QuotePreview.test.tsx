import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, it } from 'vitest'

import { QuotePreview } from './QuotePreview'

import type { QuotePreview as QuotePreviewType } from '@/shared/domain/types'

function buildPreview(overrides?: Partial<QuotePreviewType>): QuotePreviewType {
  return {
    basketId: 'basket-1',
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
        estimatedOutAmountUsd: '20',
      },
      {
        assetId: 'nep141:eth.omft.near',
        weightBps: 3000,
        spendAmount: '9',
        spendAmountUsd: '9',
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
          exitForOrderId: 'investment-1',
          spendAmount: 'ALL',
        })}
      />,
    )

    screen.getByText('Receive token')
    screen.getByText('Sell')
    screen.getByText('Leg exits (EXACT_INPUT)')
  })
})
