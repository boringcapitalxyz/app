import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'

import { useRebalancePreview } from './useRebalancePreview'
import type { RebalanceExecutionState } from '../components/RebalanceInvestmentDialog'

import type { InvestmentRow } from '@/shared/domain/types'
import type { PresentedAppError } from '@/client/ui/state/errorPresenter'
import { usePreparedOrderLifecycle } from '@/client/features/orders/hooks/usePreparedOrderLifecycle'
import { usePreparedOrderExecution } from '@/client/features/orders/hooks/usePreparedOrderExecution'
import { useAppAuth } from '@/client/integrations/auth/useAppAuth'
import { createClientAppError } from '@/client/integrations/trpc/appError'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useAccount, useWallet } from '@/client/integrations/wallet'
import { useLatestRef } from '@/client/ui/lib/useLatestRef'
import { presentAppError } from '@/client/ui/state/errorPresenter'
import { isSupportedOrderChainType } from '@/client/features/portfolio/hooks/useCloseEligibility'

function presentLocalExecutionError(
  args: Parameters<typeof createClientAppError>[0],
): PresentedAppError {
  return presentAppError(createClientAppError(args))
}

type InvestmentRebalancePageQuery = {
  data:
    | {
        investment?: {
          id: string
          status: InvestmentRow['status']
          createdAt: Date
          openAt?: Date | null
          closeAt?: Date | null
          openOrderId?: string | null
        } | null
        activeOrder?: { id: string } | null
        bucketId: string
        bucketName: string
        investedUsd: string
        valueUsd: string
        pnlUsd: string
        pnlPct: string
      }
    | null
    | undefined
  error: unknown
  isLoading: boolean
  dataUpdatedAt: number
}

type UseInvestmentRebalanceFlowArgs = {
  investmentId: string
  investmentQuery: InvestmentRebalancePageQuery
  isInvestmentOwner: boolean
}

type UseInvestmentRebalanceFlowResult = {
  openDialog: () => void
  dialogProps: {
    investment: InvestmentRow | null
    preview: ReturnType<typeof useRebalancePreview>['preview']
    onClose: () => void
    onConfirm: () => Promise<void>
    isLoading: boolean
    isSubmitting: boolean
    previewErrorMessage: string | null
    error: PresentedAppError | null
    confirmDisabledReason: string | null
    execution: RebalanceExecutionState | null
  }
}

export function useInvestmentRebalanceFlow(
  args: UseInvestmentRebalanceFlowArgs,
): UseInvestmentRebalanceFlowResult {
  const trpc = useTRPC()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const account = useAccount()
  const wallet = useWallet()
  const auth = useAppAuth()

  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [rebalanceError, setRebalanceError] =
    useState<PresentedAppError | null>(null)

  const prepareRebalanceMutation = useMutation({
    ...trpc.orders.prepareRebalance.mutationOptions(),
  })
  const rebalancePreparedExecution = usePreparedOrderExecution()
  const onRebalanceExecutionSuccess = useCallback(
    async (order: { investmentId: string }) => {
      await queryClient.invalidateQueries({
        queryKey: trpc.portfolio.getInvestmentPage.queryKey({
          investmentId: order.investmentId,
        }),
      })

      setIsDialogOpen(false)
      setRebalanceError(null)
      void navigate({
        to: '/portfolio/investments/$id',
        params: { id: order.investmentId },
      })
    },
    [navigate, queryClient, trpc.portfolio.getInvestmentPage],
  )
  const rebalanceLifecycle = usePreparedOrderLifecycle({
    onSuccess: onRebalanceExecutionSuccess,
  })

  const prepareRebalanceResetRef = useLatestRef(prepareRebalanceMutation.reset)
  const rebalancePreparedExecutionResetRef = useLatestRef(
    rebalancePreparedExecution.reset,
  )
  const rebalanceLifecycleResetRef = useLatestRef(rebalanceLifecycle.reset)

  const rebalanceInvestment = useMemo<InvestmentRow | null>(() => {
    const data = args.investmentQuery.data
    if (!isDialogOpen || !data?.investment) return null
    return {
      investmentId: data.investment.id,
      bucketId: data.bucketId,
      bucketName: data.bucketName,
      status: data.investment.status,
      createdAt: data.investment.createdAt,
      openAt: data.investment.openAt ?? undefined,
      closeAt: data.investment.closeAt ?? undefined,
      investedUsd: data.investedUsd,
      valueUsd: data.valueUsd,
      pnlUsd: data.pnlUsd,
      pnlPct: data.pnlPct,
    }
  }, [args.investmentQuery.data, isDialogOpen])
  const rebalanceInvestmentId = rebalanceInvestment?.investmentId ?? null
  const currentInvestment = args.investmentQuery.data?.investment ?? null
  const activeOrder = args.investmentQuery.data?.activeOrder ?? null
  const hasRebalanceableInvestment =
    currentInvestment != null &&
    currentInvestment.status === 'RUNNING' &&
    Boolean(currentInvestment.openOrderId)
  const canPreviewRebalance =
    args.isInvestmentOwner &&
    Boolean(rebalanceInvestmentId) &&
    hasRebalanceableInvestment &&
    !activeOrder

  const {
    preview: rebalancePreview,
    errorMessage: rebalancePreviewErrorMessage,
    isLoading: isRebalancePreviewLoading,
    reset: resetRebalancePreview,
  } = useRebalancePreview({
    investmentId: rebalanceInvestmentId,
    isOpen: isDialogOpen,
    isEligible: canPreviewRebalance,
    slippageBps: 50,
    refreshKey: args.investmentQuery.dataUpdatedAt,
  })

  const lastRebalanceInvestmentIdRef = useRef<string | null | undefined>(
    undefined,
  )
  useEffect(() => {
    if (rebalanceInvestmentId === lastRebalanceInvestmentIdRef.current) return
    lastRebalanceInvestmentIdRef.current = rebalanceInvestmentId

    setRebalanceError(null)
    resetRebalancePreview()
    prepareRebalanceResetRef.current()
    rebalancePreparedExecutionResetRef.current()
    rebalanceLifecycleResetRef.current()
  }, [rebalanceInvestmentId, resetRebalancePreview])

  const confirmDisabledReason = useMemo(() => {
    if (!rebalanceInvestment) return null
    if (!account.canMutate) {
      return 'Read-only view mode is active. Close view mode to manage investments.'
    }
    if (auth.isLoading) return 'Checking verification…'
    if (!auth.isLoggedIn) {
      return 'Verify your connected wallet to manage investments.'
    }
    if (!args.isInvestmentOwner) {
      return 'Connected wallet does not match the investment owner.'
    }
    if (args.investmentQuery.isLoading) return 'Loading investment details…'
    if (args.investmentQuery.error) {
      return presentAppError(args.investmentQuery.error).message
    }
    if (!currentInvestment) {
      return 'Unable to load investment details.'
    }
    if (rebalanceInvestment.status !== 'RUNNING') {
      return 'Only RUNNING investments can be rebalanced.'
    }
    if (!currentInvestment.openOrderId) {
      return 'Investment is missing its open order.'
    }
    if (activeOrder) {
      return 'This investment has an order in progress and cannot be rebalanced yet.'
    }
    return null
  }, [
    account.canMutate,
    args.investmentQuery.error,
    args.investmentQuery.isLoading,
    args.isInvestmentOwner,
    activeOrder,
    auth.isLoading,
    auth.isLoggedIn,
    currentInvestment,
    rebalanceInvestment,
  ])

  const isRebalanceOrderSubmitting =
    prepareRebalanceMutation.isPending || rebalancePreparedExecution.isPending
  const isSubmitting =
    isRebalanceOrderSubmitting || rebalanceLifecycle.isDismissLocked

  const onClose = useCallback(() => {
    if (isSubmitting) return
    setIsDialogOpen(false)
    resetRebalancePreview()
    setRebalanceError(null)
    rebalanceLifecycleResetRef.current()
  }, [isSubmitting, rebalanceLifecycleResetRef, resetRebalancePreview])

  useEffect(() => {
    if (args.isInvestmentOwner) return
    if (!isDialogOpen) return
    setIsDialogOpen(false)
    resetRebalancePreview()
    setRebalanceError(null)
  }, [args.isInvestmentOwner, isDialogOpen, resetRebalancePreview])

  const onConfirm = useCallback(async () => {
    if (isSubmitting) return
    setRebalanceError(null)

    if (confirmDisabledReason) {
      return
    }

    const signerChainType = wallet.state.chainType
    if (!isSupportedOrderChainType(signerChainType)) {
      setRebalanceError(
        presentLocalExecutionError({
          domain: 'WALLET',
          reason: 'CHAIN_UNSUPPORTED',
          userMessage:
            'Execution is currently supported only for EVM, Solana, NEAR, and Passkey wallets.',
        }),
      )
      return
    }

    const connectedAddress =
      wallet.statesByChain[signerChainType]?.address ?? wallet.state.address
    if (!connectedAddress) {
      setRebalanceError(
        presentLocalExecutionError({
          domain: 'WALLET',
          reason: 'NOT_CONNECTED',
          userMessage: 'Connect your wallet to execute.',
        }),
      )
      return
    }

    const targetInvestmentId =
      rebalanceInvestment?.investmentId ??
      args.investmentQuery.data?.investment?.id
    if (!targetInvestmentId) {
      setRebalanceError(
        presentLocalExecutionError({
          domain: 'SYSTEM',
          reason: 'UNEXPECTED',
          userMessage: 'Unable to load investment details.',
        }),
      )
      return
    }

    const executionResult = await rebalanceLifecycle.start(async () => {
      return await rebalancePreparedExecution.executePreparedOrder({
        userAddress: connectedAddress,
        userChainType: signerChainType,
        prepareDraft: async () =>
          await prepareRebalanceMutation.mutateAsync({
            investmentId: targetInvestmentId,
            slippageBps: 50,
          }),
        invalidateQueryKeys: [
          trpc.portfolio.getInvestmentPage.queryKey({
            investmentId: args.investmentId,
          }),
        ],
      })
    })

    if (!executionResult.ok) {
      setRebalanceError(executionResult.error)
    }
  }, [
    args.investmentId,
    args.investmentQuery.data?.investment?.id,
    confirmDisabledReason,
    isSubmitting,
    prepareRebalanceMutation,
    rebalanceInvestment?.investmentId,
    rebalanceLifecycle,
    rebalancePreparedExecution,
    trpc.portfolio.getInvestmentPage,
    wallet,
  ])

  const execution: RebalanceExecutionState | null =
    rebalanceLifecycle.phase === 'IDLE' ||
    rebalanceLifecycle.phase === 'SUBMITTING'
      ? null
      : {
          phase: rebalanceLifecycle.phase,
          orderId: rebalanceLifecycle.orderId,
          status: rebalanceLifecycle.status,
          updatedAt: rebalanceLifecycle.updatedAt,
          isRefreshing: rebalanceLifecycle.isRefreshing,
          error: rebalanceLifecycle.error,
          linkedInvestmentId: rebalanceInvestment?.investmentId ?? null,
        }

  return {
    openDialog: () => setIsDialogOpen(true),
    dialogProps: {
      investment: rebalanceInvestment,
      preview: rebalancePreview,
      onClose,
      onConfirm,
      isLoading: isRebalancePreviewLoading,
      isSubmitting,
      previewErrorMessage: rebalancePreviewErrorMessage,
      error: rebalanceError ?? rebalanceLifecycle.error,
      confirmDisabledReason,
      execution,
    },
  }
}
