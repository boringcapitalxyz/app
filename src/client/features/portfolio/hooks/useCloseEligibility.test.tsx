import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { useCloseEligibility } from './useCloseEligibility'

import type {
  InvestmentCloseRequirements,
  InvestmentRow,
} from '@/shared/domain/types'

function buildInvestment(overrides?: Partial<InvestmentRow>): InvestmentRow {
  return {
    investmentId: 'investment-1',
    bucketId: 'bucket-1',
    bucketName: 'Bucket',
    status: 'RUNNING',
    createdAt: new Date('2026-03-01T00:00:00.000Z'),
    investedUsd: '100.00',
    valueUsd: '101.00',
    pnlUsd: '1.00',
    pnlPct: '1.00',
    ...overrides,
  }
}

function buildCloseRequirements(
  overrides?: Partial<InvestmentCloseRequirements>,
): InvestmentCloseRequirements {
  return {
    requirements: [
      {
        assetId: 'nep141:wrap.near',
        amountBase: '10',
        token: { symbol: 'NEAR' },
      },
    ],
    unavailableReason: null,
    ...overrides,
  }
}

function buildArgs(
  overrides?: Partial<Parameters<typeof useCloseEligibility>[0]>,
): Parameters<typeof useCloseEligibility>[0] {
  return {
    canMutate: true,
    isAuthLoading: false,
    isLoggedIn: true,
    walletAddress: '5cM5GGHdChkRBRTYUKKkFwVHLFD9LtRmedksYFVth4yM',
    walletChainType: 'solana',
    intentsAccountId:
      '447cc5f0c44d2e61b99162221652addcf088786ef9aba7e111d4322276322720',
    exitInvestment: buildInvestment(),
    isExitDetailsLoading: false,
    exitDetailsErrorMessage: null,
    detailsInvestment: {
      activeOrderId: null,
      status: 'RUNNING',
    },
    exitOrderStatus: 'SUCCESS',
    closeRequirements: buildCloseRequirements(),
    exitSymbolOptionsCount: 1,
    isExitTokenCatalogLoading: false,
    isIntentsLoading: false,
    intentsErrorMessage: null,
    intentsBalancesByTokenId: {
      'nep141:wrap.near': '10',
    },
    ...overrides,
  }
}

describe('useCloseEligibility', () => {
  it('allows close when live balances satisfy the server-derived requirements', () => {
    const { result } = renderHook(() => useCloseEligibility(buildArgs()))

    expect(result.current.confirmDisabledReason).toBeNull()
  })

  it('surfaces insufficient balance using the server-derived token label', () => {
    const { result } = renderHook(() =>
      useCloseEligibility(
        buildArgs({
          intentsBalancesByTokenId: {
            'nep141:wrap.near': '9',
          },
        }),
      ),
    )

    expect(result.current.confirmDisabledReason).toBe(
      'Insufficient NEAR balance in Intents to close this position.',
    )
  })

  it('surfaces a server-provided close unavailability reason before balance checks', () => {
    const { result } = renderHook(() =>
      useCloseEligibility(
        buildArgs({
          closeRequirements: buildCloseRequirements({
            requirements: [],
            unavailableReason:
              'Exit is not available for this investment (missing executed token amounts).',
          }),
        }),
      ),
    )

    expect(result.current.confirmDisabledReason).toBe(
      'Exit is not available for this investment (missing executed token amounts).',
    )
  })
})
