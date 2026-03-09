import { useCallback, useMemo } from 'react'

import type {
  InvestmentCloseRequirements,
  InvestmentRow,
} from '@/shared/domain/types'
import type { ChainType } from '@/client/integrations/wallet'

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

type ExecutionContext =
  | {
      ok: false
      reason: string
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
  exitDetailsErrorMessage: string | null
  detailsInvestment: {
    activeOrderId?: string | null
    status: string
  } | null
  exitOrderStatus: string | null
  closeRequirements: InvestmentCloseRequirements | null
  exitSymbolOptionsCount: number
  isExitTokenCatalogLoading: boolean
  isIntentsLoading: boolean
  intentsErrorMessage: string | null
  intentsBalancesByTokenId: Record<string, string>
}

export function useCloseEligibility(args: UseCloseEligibilityArgs): {
  confirmDisabledReason: string | null
  resolveExecutionContext: () => ExecutionContext
} {
  const resolveExecutionContext = useCallback((): ExecutionContext => {
    if (!args.canMutate) {
      return {
        ok: false,
        reason: CLOSE_READ_ONLY_MESSAGE,
      }
    }

    if (args.isAuthLoading) {
      return {
        ok: false,
        reason: CLOSE_AUTH_LOADING_MESSAGE,
      }
    }

    if (!args.isLoggedIn) {
      return {
        ok: false,
        reason: CLOSE_LOGIN_REQUIRED_MESSAGE,
      }
    }

    if (!args.walletAddress || !args.walletChainType) {
      return {
        ok: false,
        reason: CLOSE_CONNECT_WALLET_MESSAGE,
      }
    }

    if (!isSupportedOrderChainType(args.walletChainType)) {
      return {
        ok: false,
        reason: CLOSE_UNSUPPORTED_WALLET_MESSAGE,
      }
    }

    if (!args.intentsAccountId) {
      return {
        ok: false,
        reason: CLOSE_INTENTS_ACCOUNT_MESSAGE,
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

  const confirmDisabledReason = useMemo(() => {
    if (!args.exitInvestment) return null

    const context = resolveExecutionContext()
    if (!context.ok) return context.reason

    if (args.isExitDetailsLoading) return 'Loading investment details…'
    if (args.exitDetailsErrorMessage) return args.exitDetailsErrorMessage

    if (args.exitInvestment.status === 'OPEN') {
      const investment = args.detailsInvestment
      if (!investment) return 'Investment not found.'
      if (investment.activeOrderId) {
        return 'This investment has an order in progress and cannot be closed yet.'
      }
      if (investment.status !== 'OPEN') {
        return 'Investment status changed. Refresh and try again.'
      }
      return null
    }

    const detailsInvestment = args.detailsInvestment
    if (!detailsInvestment) return 'Investment not found.'
    if (detailsInvestment.activeOrderId) {
      return 'This investment has an order in progress and cannot be closed yet.'
    }
    if (detailsInvestment.status !== 'RUNNING') {
      return 'Investment status changed. Refresh and try again.'
    }

    if (!args.exitOrderStatus) return 'Investment not found.'
    if (args.exitOrderStatus !== 'SUCCESS') {
      return 'Only successful investments can be closed.'
    }

    if (args.isExitTokenCatalogLoading && args.exitSymbolOptionsCount === 0) {
      return 'Loading close routes…'
    }

    if (args.exitSymbolOptionsCount === 0) {
      return 'No supported USDC/USDT close route is available for your wallet chain. We prioritize your connected chain, then NEAR.'
    }

    if (args.isIntentsLoading) return 'Loading Intents balances…'
    if (args.intentsErrorMessage) return args.intentsErrorMessage

    if (!args.closeRequirements) {
      return 'Close availability is unavailable right now. Refresh and try again.'
    }

    if (args.closeRequirements.unavailableReason) {
      return args.closeRequirements.unavailableReason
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
        return 'Close availability is unavailable right now. Refresh and try again.'
      }

      if (availableBase < requiredBase) {
        const label = requirement.token?.symbol ?? requirement.assetId
        return `Insufficient ${label} balance in Intents to close this position.`
      }
    }

    return null
  }, [
    args.detailsInvestment,
    args.exitDetailsErrorMessage,
    args.exitInvestment,
    args.exitOrderStatus,
    args.exitSymbolOptionsCount,
    args.closeRequirements,
    args.intentsBalancesByTokenId,
    args.intentsErrorMessage,
    args.isExitDetailsLoading,
    args.isExitTokenCatalogLoading,
    args.isIntentsLoading,
    resolveExecutionContext,
  ])

  return {
    confirmDisabledReason,
    resolveExecutionContext,
  }
}
