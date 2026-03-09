import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { useBucketOrderStatus } from './useBucketOrderStatus'

import { createClientAppError } from '@/client/integrations/trpc/appError'
import { presentAppError } from '@/client/ui/state/errorPresenter'

function buildPreviewError(args: Parameters<typeof createClientAppError>[0]) {
  return presentAppError(createClientAppError(args))
}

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
    previewError: null,
    previewIsPending: false,
    ...overrides,
  }
}

describe('useBucketOrderStatus preview errors', () => {
  it('maps tiny-route quote failures to actionable guidance', () => {
    const status = useBucketOrderStatus(
      buildReadyArgs({
        previewError: buildPreviewError({
          domain: 'QUOTE',
          reason: 'ROUTE_AMOUNT_TOO_SMALL',
        }),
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
        previewError: buildPreviewError({
          domain: 'QUOTE',
          reason: 'UPSTREAM_UNAVAILABLE',
        }),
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
        previewError: buildPreviewError({
          domain: 'QUOTE',
          reason: 'NO_LIQUIDITY',
        }),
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
        previewError: buildPreviewError({
          domain: 'SYSTEM',
          reason: 'UNEXPECTED',
          userMessage: 'Something went wrong. Try again.',
        }),
      }),
    )

    render(<div>{status.message}</div>)
    expect(
      screen.getByText(
        'Quote preview failed: Something went wrong. Try again.',
      ),
    ).toBeTruthy()
  })
})
