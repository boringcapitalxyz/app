import { useCallback, useMemo } from 'react'

import type {
  InvestmentCloseRequirements,
  InvestmentRow,
} from '@/shared/domain/types'
import type { ChainType } from '@/client/integrations/wallet'
import type { PresentedAppError } from '@/client/ui/state/errorPresenter'
import { createClientAppError } from '@/client/integrations/trpc/appError'
import { presentAppError } from '@/client/ui/state/errorPresenter'

export type SupportedOrderChainType = Extract<
  ChainType,
  'evm' | 'solana' | 'near' | 'webauthn'
>

export const CLOSE_READ_ONLY_MESSAGE =
  'Read-only view mode is active. Close view mode to manage investments.'
export const CLOSE_AUTH_LOADING_MESSAGE = 'Checking verification…'
export const CLOSE_LOGIN_REQUIRED_MESSAGE =
  'Verify your connected wallet to manage investments.'
export const CLOSE_CONNECT_WALLET_MESSAGE = 'Connect your wallet to continue.'
export const CLOSE_UNSUPPORTED_WALLET_MESSAGE =
  'Managing investments is supported only for NEAR/EVM/Solana/Passkey wallets.'
export const CLOSE_INTENTS_ACCOUNT_MESSAGE =
  'Unable to derive Intents account ID for the connected wallet.'

export type CloseEligibilityNoticeCode =
  | 'AUTH_LOADING'
  | 'DETAILS_LOADING'
  | 'ROUTES_LOADING'
  | 'INTENTS_LOADING'

export type CloseEligibilityIssue =
  | {
      kind: 'notice'
      code: CloseEligibilityNoticeCode
      message: string
    }
  | {
      kind: 'error'
      error: PresentedAppError
    }

export function isSupportedOrderChainType(
  chainType: ChainType | undefined,
): chainType is SupportedOrderChainType {
  return (
    chainType === 'near' ||
    chainType === 'evm' ||
    chainType === 'solana' ||
    chainType === 'webauthn'
  )
}

function createCloseNotice(
  code: CloseEligibilityNoticeCode,
  message: string,
): CloseEligibilityIssue {
  return { kind: 'notice', code, message }
}

function createCloseError(args: Parameters<typeof createClientAppError>[0]) {
  return {
    kind: 'error',
    error: presentAppError(createClientAppError(args)),
  } satisfies CloseEligibilityIssue
}

export function getCloseEligibilityIssueMessage(
  issue: CloseEligibilityIssue,
): string {
  return issue.kind === 'notice' ? issue.message : issue.error.message
}

function wrapCloseError(error: PresentedAppError): CloseEligibilityIssue {
  return {
    kind: 'error',
    error,
  }
}

type ExecutionContext =
  | {
      ok: false
      issue: CloseEligibilityIssue
    }
  | {
      ok: true
      userAddress: string
      walletChain: SupportedOrderChainType
      intentsAccountId: string
    }

type UseCloseEligibilityArgs = {
  canMutate: boolean
  isAuthLoading: boolean
  isLoggedIn: boolean
  walletAddress: string | undefined
  walletChainType: ChainType | undefined
  intentsAccountId: string | null
  exitInvestment: InvestmentRow | null
  isExitDetailsLoading: boolean
  exitDetailsError: PresentedAppError | null
  detailsInvestment: {
    activeOrderId?: string | null
    status: string
  } | null
  exitOrderStatus: string | null
  closeRequirements: InvestmentCloseRequirements | null
  exitSymbolOptionsCount: number
  isExitTokenCatalogLoading: boolean
  isIntentsLoading: boolean
  intentsError: PresentedAppError | null
  intentsBalancesByTokenId: Record<string, string>
}

export function useCloseEligibility(args: UseCloseEligibilityArgs): {
  confirmDisabledIssue: CloseEligibilityIssue | null
  resolveExecutionContext: () => ExecutionContext
} {
  const resolveExecutionContext = useCallback((): ExecutionContext => {
    if (!args.canMutate) {
      return {
        ok: false,
        issue: createCloseError({
          domain: 'AUTH',
          reason: 'VIEW_MODE_READ_ONLY',
          userMessage: CLOSE_READ_ONLY_MESSAGE,
        }),
      }
    }

    if (args.isAuthLoading) {
      return {
        ok: false,
        issue: createCloseNotice('AUTH_LOADING', CLOSE_AUTH_LOADING_MESSAGE),
      }
    }

    if (!args.isLoggedIn) {
      return {
        ok: false,
        issue: createCloseError({
          domain: 'AUTH',
          reason: 'LOGIN_REQUIRED',
          userMessage: CLOSE_LOGIN_REQUIRED_MESSAGE,
        }),
      }
    }

    if (!args.walletAddress || !args.walletChainType) {
      return {
        ok: false,
        issue: createCloseError({
          domain: 'WALLET',
          reason: 'NOT_CONNECTED',
          userMessage: CLOSE_CONNECT_WALLET_MESSAGE,
        }),
      }
    }

    if (!isSupportedOrderChainType(args.walletChainType)) {
      return {
        ok: false,
        issue: createCloseError({
          domain: 'WALLET',
          reason: 'CHAIN_UNSUPPORTED',
          userMessage: CLOSE_UNSUPPORTED_WALLET_MESSAGE,
        }),
      }
    }

    if (!args.intentsAccountId) {
      return {
        ok: false,
        issue: createCloseError({
          domain: 'SYSTEM',
          reason: 'UNEXPECTED',
          userMessage: CLOSE_INTENTS_ACCOUNT_MESSAGE,
        }),
      }
    }

    return {
      ok: true,
      userAddress: args.walletAddress,
      walletChain: args.walletChainType,
      intentsAccountId: args.intentsAccountId,
    }
  }, [
    args.canMutate,
    args.intentsAccountId,
    args.isAuthLoading,
    args.isLoggedIn,
    args.walletAddress,
    args.walletChainType,
  ])

  const confirmDisabledIssue = useMemo(() => {
    if (!args.exitInvestment) return null

    const context = resolveExecutionContext()
    if (!context.ok) return context.issue

    if (args.isExitDetailsLoading) {
      return createCloseNotice('DETAILS_LOADING', 'Loading investment details…')
    }
    if (args.exitDetailsError) {
      return wrapCloseError(args.exitDetailsError)
    }

    if (args.exitInvestment.status === 'OPEN') {
      const investment = args.detailsInvestment
      if (!investment) {
        return createCloseError({
          domain: 'INVESTMENT',
          reason: 'NOT_FOUND',
        })
      }
      if (investment.activeOrderId) {
        return createCloseError({
          domain: 'ORDER',
          reason: 'ALREADY_IN_PROGRESS',
          userMessage:
            'This investment has an order in progress and cannot be closed yet.',
        })
      }
      if (investment.status !== 'OPEN') {
        return createCloseError({
          domain: 'INVESTMENT',
          reason: 'STATE_CHANGED',
        })
      }
      return null
    }

    const detailsInvestment = args.detailsInvestment
    if (!detailsInvestment) {
      return createCloseError({
        domain: 'INVESTMENT',
        reason: 'NOT_FOUND',
      })
    }
    if (detailsInvestment.activeOrderId) {
      return createCloseError({
        domain: 'ORDER',
        reason: 'ALREADY_IN_PROGRESS',
        userMessage:
          'This investment has an order in progress and cannot be closed yet.',
      })
    }
    if (detailsInvestment.status !== 'RUNNING') {
      return createCloseError({
        domain: 'INVESTMENT',
        reason: 'STATE_CHANGED',
      })
    }

    if (!args.exitOrderStatus) {
      return createCloseError({
        domain: 'SYSTEM',
        reason: 'UNEXPECTED',
        userMessage: 'Investment details are unavailable right now.',
      })
    }
    if (args.exitOrderStatus !== 'SUCCESS') {
      return createCloseError({
        domain: 'INVESTMENT',
        reason: 'STATE_NOT_CLOSABLE',
        userMessage: 'Only successful investments can be closed.',
      })
    }

    if (args.isExitTokenCatalogLoading && args.exitSymbolOptionsCount === 0) {
      return createCloseNotice('ROUTES_LOADING', 'Loading close routes…')
    }

    if (args.exitSymbolOptionsCount === 0) {
      return createCloseError({
        domain: 'INVESTMENT',
        reason: 'STATE_NOT_CLOSABLE',
        userMessage:
          'No supported USDC/USDT close route is available for your wallet chain. We prioritize your connected chain, then NEAR.',
      })
    }

    if (args.isIntentsLoading) {
      return createCloseNotice('INTENTS_LOADING', 'Loading Intents balances…')
    }
    if (args.intentsError) {
      return wrapCloseError(args.intentsError)
    }

    if (!args.closeRequirements) {
      return createCloseError({
        domain: 'SYSTEM',
        reason: 'UNEXPECTED',
        userMessage:
          'Close availability is unavailable right now. Refresh and try again.',
      })
    }

    if (args.closeRequirements.unavailableReason) {
      return createCloseError({
        domain: 'INVESTMENT',
        reason: 'STATE_NOT_CLOSABLE',
        userMessage: args.closeRequirements.unavailableReason,
      })
    }

    for (const requirement of args.closeRequirements.requirements) {
      const raw = Object.hasOwn(
        args.intentsBalancesByTokenId,
        requirement.assetId,
      )
        ? args.intentsBalancesByTokenId[requirement.assetId]
        : '0'

      let availableBase = 0n
      try {
        availableBase = BigInt(raw)
      } catch {
        availableBase = 0n
      }

      let requiredBase = 0n
      try {
        requiredBase = BigInt(requirement.amountBase)
      } catch {
        return createCloseError({
          domain: 'SYSTEM',
          reason: 'UNEXPECTED',
          userMessage:
            'Close availability is unavailable right now. Refresh and try again.',
        })
      }

      if (availableBase < requiredBase) {
        const label = requirement.token?.symbol ?? requirement.assetId
        return createCloseError({
          domain: 'ORDER',
          reason: 'BALANCE_INSUFFICIENT',
          userMessage: `Insufficient ${label} balance in Intents to close this position.`,
        })
      }
    }

    return null
  }, [
    args.detailsInvestment,
    args.exitDetailsError,
    args.exitInvestment,
    args.exitOrderStatus,
    args.exitSymbolOptionsCount,
    args.closeRequirements,
    args.intentsBalancesByTokenId,
    args.intentsError,
    args.isExitDetailsLoading,
    args.isExitTokenCatalogLoading,
    args.isIntentsLoading,
    resolveExecutionContext,
  ])

  return {
    confirmDisabledIssue,
    resolveExecutionContext,
  }
}
