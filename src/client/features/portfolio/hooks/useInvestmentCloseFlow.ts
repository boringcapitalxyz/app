import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'

import { buildCloseSymbolOptions, pickCloseToTokenId } from '../lib/closeRoutes'
import { useCloseEligibility } from './useCloseEligibility'
import { useCloseQuotePreview } from './useCloseQuotePreview'
import type {
  CloseInvestmentDialogConfirmArgs,
  CloseInvestmentDialogExecutionState,
  CloseSkippedLeg,
  CloseSymbolOption,
  CloseToSymbol,
} from '../lib/closeFlow'

import type {
  InvestmentCloseRequirements,
  InvestmentRow,
  Order,
  QuotePreview,
} from '@/shared/domain/types'
import type { DepositToken } from '@/client/features/deposit'
import { usePreparedOrderLifecycle } from '@/client/features/orders/hooks/usePreparedOrderLifecycle'
import { usePreparedOrderExecution } from '@/client/features/orders/hooks/usePreparedOrderExecution'
import { useIntentsBalances } from '@/client/hooks/useIntentsBalances'
import { useAppAuth } from '@/client/integrations/auth/useAppAuth'
import { createClientAppError } from '@/client/integrations/trpc/appError'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useAccount, useWallet } from '@/client/integrations/wallet'
import { useLatestRef } from '@/client/ui/lib/useLatestRef'
import { presentAppError } from '@/client/ui/state/errorPresenter'

type InvestmentCloseDetails = {
  investment?: {
    status: InvestmentRow['status']
  } | null
  openOrder?: {
    status: Order['status']
  } | null
  activeOrder?: {
    id: string
  } | null
  closeRequirements?: InvestmentCloseRequirements | null
}

type InvestmentCloseDetailsQuery = {
  data: InvestmentCloseDetails | null | undefined
  isLoading: boolean
  error: unknown
  dataUpdatedAt: number
  refetch: () => Promise<{ data: InvestmentCloseDetails | null | undefined }>
}

type UseInvestmentCloseFlowArgs = {
  investment: InvestmentRow | null
  detailsQuery: InvestmentCloseDetailsQuery
  onRequestClose: () => void
  onCloseOpenSuccess?: (args: {
    investmentId: string
    intentsAccountId: string
  }) => void | Promise<void>
  onExecutionSuccess?: (args: {
    investmentId: string
    intentsAccountId: string
  }) => void | Promise<void>
}

type UseInvestmentCloseFlowDialogProps = {
  investment: InvestmentRow | null
  onClose: () => void
  onConfirm: (args: CloseInvestmentDialogConfirmArgs) => Promise<void>
  symbolOptions: Array<CloseSymbolOption>
  isSubmitting: boolean
  error: ReturnType<typeof useCloseEligibility>['confirmDisabledIssue']
  confirmDisabledIssue: ReturnType<
    typeof useCloseEligibility
  >['confirmDisabledIssue']
  onCloseToSymbolChange: (symbol: CloseToSymbol) => void
  isQuoteLoading: boolean
  quoteError: ReturnType<typeof useCloseQuotePreview>['error']
  closeQuotePreview: QuotePreview | null
  skippedLegs: Array<CloseSkippedLeg>
  execution: CloseInvestmentDialogExecutionState | null
}

type UseInvestmentCloseFlowResult = {
  intents: ReturnType<typeof useIntentsBalances>
  dialogProps: UseInvestmentCloseFlowDialogProps
}

function toCloseEligibilityErrorIssue(error: unknown) {
  return {
    kind: 'error' as const,
    error: presentAppError(error),
  }
}

export function useInvestmentCloseFlow(
  args: UseInvestmentCloseFlowArgs,
): UseInvestmentCloseFlowResult {
  const trpc = useTRPC()
  const account = useAccount()
  const wallet = useWallet()
  const auth = useAppAuth()

  const [closeQuoteSymbol, setCloseQuoteSymbol] =
    useState<CloseToSymbol>('USDC')
  const [exitIssue, setExitIssue] =
    useState<UseInvestmentCloseFlowDialogProps['error']>(null)

  const onRequestCloseRef = useLatestRef(args.onRequestClose)
  const onCloseOpenSuccessRef = useLatestRef(args.onCloseOpenSuccess)
  const onExecutionSuccessRef = useLatestRef(args.onExecutionSuccess)

  const closeRequirements = args.detailsQuery.data?.closeRequirements ?? null
  const closeRequirementTokenIds = useMemo(() => {
    const out = Array.from(
      new Set(
        (closeRequirements?.requirements ?? [])
          .map((requirement) => requirement.assetId)
          .filter(Boolean),
      ),
    )
    out.sort((a, b) => a.localeCompare(b))
    return out
  }, [closeRequirements])

  const intents = useIntentsBalances({
    tokenSource: 'owned',
    additionalTokenIds: closeRequirementTokenIds,
  })

  const exitTokenCatalogQuery = useQuery({
    ...trpc.deposit.tokens.queryOptions(),
    enabled: Boolean(args.investment),
  })
  const exitTokenCatalog = (exitTokenCatalogQuery.data ??
    []) as Array<DepositToken>
  const exitTokenUniverse = useMemo(() => {
    const byId = new Map<string, DepositToken>()
    for (const token of exitTokenCatalog) byId.set(token.id, token)
    for (const token of intents.tokens) {
      if (!byId.has(token.id)) byId.set(token.id, token)
    }
    return Array.from(byId.values())
  }, [exitTokenCatalog, intents.tokens])

  const prepareExitMutation = useMutation({
    ...trpc.orders.prepareExit.mutationOptions(),
  })
  const closeOpenMutation = useMutation({
    ...trpc.orders.closeOpenInvestment.mutationOptions(),
  })
  const preparedExecution = usePreparedOrderExecution()
  const onExitExecutionSuccess = useCallback(async (order: Order) => {
    onRequestCloseRef.current()
    setExitIssue(null)
    await onExecutionSuccessRef.current?.({
      investmentId: order.investmentId,
      intentsAccountId: order.intentsAccountId,
    })
  }, [])
  const exitLifecycle = usePreparedOrderLifecycle({
    onSuccess: onExitExecutionSuccess,
  })

  const prepareExitResetRef = useLatestRef(prepareExitMutation.reset)
  const closeOpenResetRef = useLatestRef(closeOpenMutation.reset)
  const preparedExecutionResetRef = useLatestRef(preparedExecution.reset)
  const exitLifecycleResetRef = useLatestRef(exitLifecycle.reset)

  const exitInvestmentId = args.investment?.investmentId ?? null
  const exitInvestmentStatus = args.investment?.status ?? null
  const walletAddress = wallet.state.address
  const walletChain = wallet.state.chainType
  const walletNetwork = wallet.state.network
  const detailsInvestment = args.detailsQuery.data?.investment ?? null
  const exitOrder = args.detailsQuery.data?.openOrder ?? null
  const hasExitDetails = Boolean(args.detailsQuery.data)
  const exitDetailsStatus = detailsInvestment?.status ?? null
  const exitDetailsActiveOrderId =
    args.detailsQuery.data?.activeOrder?.id ?? null
  const exitOpenOrderStatus = exitOrder?.status ?? null

  const {
    quotePreview: exitQuotePreview,
    skippedLegs: exitQuoteSkippedLegs,
    error: exitQuoteError,
    isLoading: isExitQuoteLoading,
    reset: resetExitQuotePreview,
  } = useCloseQuotePreview({
    exitInvestmentId,
    exitInvestmentStatus,
    closeQuoteSymbol,
    exitTokenUniverse,
    walletAddress,
    walletChainType: walletChain,
    walletNetwork,
    isExitDetailsLoading: args.detailsQuery.isLoading,
    hasExitDetails,
    exitDetailsActiveOrderId,
    exitDetailsStatus,
    exitOpenOrderStatus,
    exitDetailsUpdatedAt: args.detailsQuery.dataUpdatedAt,
  })

  const lastExitInvestmentIdRef = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    // useMutation() results are not referentially stable, so avoid an effect that
    // runs every render and repeatedly calls reset(). Only reset when the
    // selected investment changes.
    const investmentId = exitInvestmentId
    if (investmentId === lastExitInvestmentIdRef.current) return
    lastExitInvestmentIdRef.current = investmentId

    setExitIssue(null)
    setCloseQuoteSymbol('USDC')
    resetExitQuotePreview()
    prepareExitResetRef.current()
    closeOpenResetRef.current()
    preparedExecutionResetRef.current()
    exitLifecycleResetRef.current()
  }, [exitInvestmentId, resetExitQuotePreview])

  const exitSymbolOptions = useMemo(
    () => buildCloseSymbolOptions(exitTokenUniverse),
    [exitTokenUniverse],
  )

  const {
    confirmDisabledIssue: exitConfirmDisabledIssue,
    resolveExecutionContext,
  } = useCloseEligibility({
    canMutate: account.canMutate,
    isAuthLoading: auth.isLoading,
    isLoggedIn: auth.isLoggedIn,
    walletAddress,
    walletChainType: walletChain,
    intentsAccountId: intents.intentsAccountId,
    exitInvestment: args.investment,
    isExitDetailsLoading: args.detailsQuery.isLoading,
    exitDetailsError: args.detailsQuery.error
      ? presentAppError(args.detailsQuery.error)
      : null,
    detailsInvestment,
    exitOrderStatus: exitOrder?.status ?? null,
    closeRequirements,
    exitSymbolOptionsCount: exitSymbolOptions.length,
    isExitTokenCatalogLoading: exitTokenCatalogQuery.isLoading,
    isIntentsLoading: intents.isLoading,
    intentsError: intents.error,
    intentsBalancesByTokenId: intents.balancesByTokenId,
  })

  const isExitOrderSubmitting =
    prepareExitMutation.isPending || preparedExecution.isPending
  const isClosingOpen = closeOpenMutation.isPending
  const isSubmittingExitDialog =
    isExitOrderSubmitting || isClosingOpen || exitLifecycle.isDismissLocked

  const onClose = useCallback(() => {
    if (isSubmittingExitDialog) return
    resetExitQuotePreview()
    setExitIssue(null)
    exitLifecycleResetRef.current()
    onRequestCloseRef.current()
  }, [isSubmittingExitDialog, resetExitQuotePreview])

  const onConfirm = useCallback(
    async (confirmArgs: CloseInvestmentDialogConfirmArgs) => {
      if (isSubmittingExitDialog) return
      setExitIssue(null)

      const executionContext = resolveExecutionContext()
      if (!executionContext.ok) {
        setExitIssue(executionContext.issue)
        return
      }

      const { userAddress, walletChain: executionWalletChain } =
        executionContext

      if (confirmArgs.intent === 'EXIT' && exitConfirmDisabledIssue) {
        setExitIssue(exitConfirmDisabledIssue)
        return
      }

      if (confirmArgs.intent === 'CLOSE_OPEN') {
        try {
          await closeOpenMutation.mutateAsync({
            investmentId: confirmArgs.investment.investmentId,
          })
          onRequestCloseRef.current()
          setExitIssue(null)
          await onCloseOpenSuccessRef.current?.({
            investmentId: confirmArgs.investment.investmentId,
            intentsAccountId: executionContext.intentsAccountId,
          })
        } catch (err) {
          setExitIssue(toCloseEligibilityErrorIssue(err))
        }
        return
      }

      const details =
        args.detailsQuery.data ??
        (await args.detailsQuery.refetch().then((result) => result.data))
      const order = details?.openOrder ?? null
      if (!order) {
        setExitIssue(
          toCloseEligibilityErrorIssue(
            createClientAppError({
              domain: 'SYSTEM',
              reason: 'UNEXPECTED',
              userMessage: 'Unable to load investment details.',
            }),
          ),
        )
        return
      }

      const exitToTokenId = pickCloseToTokenId({
        tokens: exitTokenUniverse,
        closeToSymbol: confirmArgs.closeToSymbol,
        walletChainType: executionWalletChain,
        walletNetwork,
      })
      if (!exitToTokenId) {
        setExitIssue(
          toCloseEligibilityErrorIssue(
            createClientAppError({
              domain: 'INVESTMENT',
              reason: 'STATE_NOT_CLOSABLE',
              userMessage: `No ${confirmArgs.closeToSymbol} close route is currently available for your wallet chain.`,
            }),
          ),
        )
        return
      }

      const executionResult = await exitLifecycle.start(async () => {
        return await preparedExecution.executePreparedOrder({
          userAddress,
          userChainType: executionWalletChain,
          prepareDraft: async () =>
            await prepareExitMutation.mutateAsync({
              investmentId: confirmArgs.investment.investmentId,
              exitToTokenId,
              slippageBps: 50,
            }),
        })
      })

      if (!executionResult.ok) {
        setExitIssue({
          kind: 'error',
          error: executionResult.error,
        })
      }
    },
    [
      args.detailsQuery,
      closeOpenMutation,
      exitConfirmDisabledIssue,
      exitLifecycle,
      exitTokenUniverse,
      isSubmittingExitDialog,
      prepareExitMutation,
      preparedExecution,
      resolveExecutionContext,
      walletNetwork,
    ],
  )

  const execution: CloseInvestmentDialogExecutionState | null =
    exitLifecycle.phase === 'IDLE' || exitLifecycle.phase === 'SUBMITTING'
      ? null
      : {
          phase: exitLifecycle.phase,
          orderId: exitLifecycle.orderId,
          status: exitLifecycle.status,
          updatedAt: exitLifecycle.updatedAt,
          isRefreshing: exitLifecycle.isRefreshing,
          error: exitLifecycle.error,
          linkedInvestmentId: args.investment?.investmentId ?? null,
        }

  return {
    intents,
    dialogProps: {
      investment: args.investment,
      onClose,
      onConfirm,
      symbolOptions: exitSymbolOptions,
      isSubmitting: isSubmittingExitDialog,
      error:
        exitIssue ??
        (exitLifecycle.error
          ? {
              kind: 'error',
              error: exitLifecycle.error,
            }
          : null),
      confirmDisabledIssue: exitConfirmDisabledIssue,
      onCloseToSymbolChange: setCloseQuoteSymbol,
      isQuoteLoading: isExitQuoteLoading,
      quoteError: exitQuoteError,
      closeQuotePreview: exitQuotePreview,
      skippedLegs: exitQuoteSkippedLegs,
      execution,
    },
  }
}
