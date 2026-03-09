import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import {
  getCloseEligibilityIssueMessage,
  useCloseEligibility,
} from './useCloseEligibility'
import type {
  InvestmentCloseRequirements,
  InvestmentRow,
} from '@/shared/domain/types'
import { presentAppError } from '@/client/ui/state/errorPresenter'
import { createClientAppError } from '@/client/integrations/trpc/appError'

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
    exitDetailsError: null,
    detailsInvestment: {
      activeOrderId: null,
      status: 'RUNNING',
    },
    exitOrderStatus: 'SUCCESS',
    closeRequirements: buildCloseRequirements(),
    exitSymbolOptionsCount: 1,
    isExitTokenCatalogLoading: false,
    isIntentsLoading: false,
    intentsError: null,
    intentsBalancesByTokenId: {
      'nep141:wrap.near': '10',
    },
    ...overrides,
  }
}

describe('useCloseEligibility', () => {
  it('allows close when live balances satisfy the server-derived requirements', () => {
    const { result } = renderHook(() => useCloseEligibility(buildArgs()))

    expect(result.current.confirmDisabledIssue).toBeNull()
  })

  it('surfaces insufficient balance as ORDER.BALANCE_INSUFFICIENT', () => {
    const { result } = renderHook(() =>
      useCloseEligibility(
        buildArgs({
          intentsBalancesByTokenId: {
            'nep141:wrap.near': '9',
          },
        }),
      ),
    )

    expect(result.current.confirmDisabledIssue).toMatchObject({
      kind: 'error',
      error: {
        appError: {
          machine: {
            domain: 'ORDER',
            reason: 'BALANCE_INSUFFICIENT',
          },
        },
      },
    })
    expect(
      getCloseEligibilityIssueMessage(result.current.confirmDisabledIssue!),
    ).toBe('Insufficient NEAR balance in Intents to close this position.')
  })

  it('preserves a server-provided close unavailability message on INVESTMENT.STATE_NOT_CLOSABLE', () => {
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

    expect(result.current.confirmDisabledIssue).toMatchObject({
      kind: 'error',
      error: {
        appError: {
          machine: {
            domain: 'INVESTMENT',
            reason: 'STATE_NOT_CLOSABLE',
          },
        },
      },
    })
    expect(
      getCloseEligibilityIssueMessage(result.current.confirmDisabledIssue!),
    ).toBe(
      'Exit is not available for this investment (missing executed token amounts).',
    )
  })

  it('passes through typed upstream detail errors instead of flattening them to strings', () => {
    const detailsError = presentAppError(
      createClientAppError({
        domain: 'INVESTMENT',
        reason: 'STATE_CHANGED',
      }),
    )

    const { result } = renderHook(() =>
      useCloseEligibility(
        buildArgs({
          exitDetailsError: detailsError,
        }),
      ),
    )

    expect(result.current.confirmDisabledIssue).toEqual({
      kind: 'error',
      error: detailsError,
    })
  })
})
