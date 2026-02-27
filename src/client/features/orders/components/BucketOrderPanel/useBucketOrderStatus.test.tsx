import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { useBucketOrderStatus } from './useBucketOrderStatus'

function buildReadyArgs(
  overrides: Partial<Parameters<typeof useBucketOrderStatus>[0]> = {},
): Parameters<typeof useBucketOrderStatus>[0] {
  return {
    form: {
      canonicalFundingDecimals: 6,
      fundingSymbol: 'USDT',
      isSpendAmountTooPrecise: false,
      isSpendAmountValid: true,
      missingIntentsBalanceFormatted: null,
    },
    signerChainType: 'near',
    signerAddress: 'alice.near',
    intents: {
      intentsAccountId: 'intents.alice',
      isLoading: false,
      errorMessage: null,
    },
    previewErrorMessage: null,
    previewIsPending: false,
    ...overrides,
  }
}

describe('useBucketOrderStatus preview errors', () => {
  it('maps tiny-route quote failures to actionable guidance', () => {
    const status = useBucketOrderStatus(
      buildReadyArgs({
        previewErrorMessage:
          'Amount too small for one or more routes. Increase amount or reduce split complexity. Try a larger spend amount or fewer funding tokens.',
      }),
    )

    render(<div>{status.message}</div>)
    expect(
      screen.getByText(
        'Next: quote unavailable for tiny split routes. Increase amount or reduce split complexity.',
      ),
    ).toBeTruthy()
  })

  it('maps upstream quote outages to retry guidance', () => {
    const status = useBucketOrderStatus(
      buildReadyArgs({
        previewErrorMessage:
          'Quote service is temporarily unavailable. Try again.',
      }),
    )

    render(<div>{status.message}</div>)
    expect(
      screen.getByText(
        'Next: quote service temporarily unavailable. Try again.',
      ),
    ).toBeTruthy()
  })

  it('maps no-liquidity quote failures to bucket/token guidance', () => {
    const status = useBucketOrderStatus(
      buildReadyArgs({
        previewErrorMessage:
          'HTTP 400 Bad Request for https://1click.chaindefuser.com/v0/quote: No liquidity available',
      }),
    )

    render(<div>{status.message}</div>)
    expect(
      screen.getByText(
        'Next: no liquidity on one or more routes. Try NEAR USDC/USDT or a different bucket.',
      ),
    ).toBeTruthy()
  })

  it('keeps fallback messaging for unknown preview errors', () => {
    const status = useBucketOrderStatus(
      buildReadyArgs({
        previewErrorMessage: 'unexpected upstream issue',
      }),
    )

    render(<div>{status.message}</div>)
    expect(
      screen.getByText('Quote preview failed: unexpected upstream issue'),
    ).toBeTruthy()
  })
})
