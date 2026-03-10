import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useInvestmentCloseFlow } from '../hooks/useInvestmentCloseFlow'
import { useRebalancePreview } from '../hooks/useRebalancePreview'
import {
  buildInvestmentAssetPerformanceRows,
  sliceComparisonToOpenCloseWindow,
} from '../lib/investmentPerformance'
import { InvestmentAssetBreakdownTable } from './InvestmentAssetBreakdownTable'
import { InvestmentSummaryCards } from './InvestmentSummaryCards'
import { CloseInvestmentDialog } from './CloseInvestmentDialog'
import { RebalanceInvestmentDialog } from './RebalanceInvestmentDialog'
import type { RebalanceExecutionState } from './RebalanceInvestmentDialog'

import type { DepositToken } from '@/client/features/deposit'
import type { ChainType } from '@/client/integrations/wallet'
import type { PresentedAppError } from '@/client/ui/state/errorPresenter'
import type {
  InvestmentRow,
  QuotePreview as QuotePreviewType,
} from '@/shared/domain/types'
import { BucketDetail, PerformanceChart } from '@/client/features/buckets'
import { DepositWidget } from '@/client/features/deposit'
import {
  BucketOrderPanel,
  OrderExecutionStatusPanel,
  QuotePreview,
} from '@/client/features/orders'
import { usePreparedOrderLifecycle } from '@/client/features/orders/hooks/usePreparedOrderLifecycle'
import { usePreparedOrderExecution } from '@/client/features/orders/hooks/usePreparedOrderExecution'
import { isTerminalOrderStatus } from '@/client/features/orders/lib/orderStatus'
import { useAppAuth } from '@/client/integrations/auth/useAppAuth'
import {
  createClientAppError,
  normalizeAppError,
} from '@/client/integrations/trpc/appError'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useAccount, useWallet } from '@/client/integrations/wallet'
import { AppErrorPanel } from '@/client/ui/components/AppErrorPanel'
import { Identifier } from '@/client/ui/components/Identifier'
import { InlineLoadingIndicator } from '@/client/ui/components/InlineLoadingIndicator'
import { useLatestRef } from '@/client/ui/lib/useLatestRef'
import { presentAppError } from '@/client/ui/state/errorPresenter'
import { isSupportedOrderChainType } from '@/client/features/portfolio/hooks/useCloseEligibility'

type ConfirmState = {
  preview: QuotePreviewType
  fundingToken: DepositToken
  inputs: {
    investmentId?: string
    bucketId: string
    spendAmount: string
    slippageBps: number
    signerChainType: ChainType
    signerAddress: string
    funding:
      | { mode: 'SINGLE'; fundingTokenId: string }
      | {
          mode: 'MULTI'
          allocations: Array<{ fundingTokenId: string; amountBase: string }>
        }
  }
}

function parseFiniteDecimal(value: string | null | undefined): number | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed.length) return null
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed)) return null
  return parsed
}

function presentLocalExecutionError(
  args: Parameters<typeof createClientAppError>[0],
): PresentedAppError {
  return presentAppError(createClientAppError(args))
}

function isOrderNotFoundError(err: unknown): boolean {
  if (!err) return false
  const appError = normalizeAppError(err)
  return (
    appError.machine.domain === 'ORDER' &&
    appError.machine.reason === 'NOT_FOUND'
  )
}

function normalizeAccountId(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed.length) return null
  return trimmed.toLowerCase()
}

export function InvestmentPage({ investmentId }: { investmentId: string }) {
  const trpc = useTRPC()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const account = useAccount()
  const wallet = useWallet()
  const auth = useAppAuth()

  const investmentQuery = useQuery({
    ...trpc.portfolio.getInvestmentPage.queryOptions({ investmentId }),
    refetchInterval: 60_000,
  })

  const [depositPrefill, setDepositPrefill] = useState<{
    originAssetId?: string
    amount?: string
  } | null>(null)
  const [postDepositRefreshNonce, setPostDepositRefreshNonce] = useState(0)
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null)
  const [executeError, setExecuteError] = useState<PresentedAppError | null>(
    null,
  )
  const [isExitDialogOpen, setIsExitDialogOpen] = useState(false)
  const [isRebalanceDialogOpen, setIsRebalanceDialogOpen] = useState(false)
  const [rebalanceError, setRebalanceError] =
    useState<PresentedAppError | null>(null)

  const prepareInvestMutation = useMutation({
    ...trpc.orders.prepareInvest.mutationOptions(),
  })
  const prepareRebalanceMutation = useMutation({
    ...trpc.orders.prepareRebalance.mutationOptions(),
  })
  const investPreparedExecution = usePreparedOrderExecution()
  const rebalancePreparedExecution = usePreparedOrderExecution()
  const onInvestExecutionSuccess = useCallback(
    async (order: { investmentId: string }) => {
      await queryClient.invalidateQueries({
        queryKey: trpc.portfolio.getInvestmentPage.queryKey({
          investmentId: order.investmentId,
        }),
      })

      setConfirmState(null)
      setExecuteError(null)
      void navigate({
        to: '/portfolio/investments/$id',
        params: { id: order.investmentId },
      })
    },
    [navigate, queryClient, trpc.portfolio.getInvestmentPage],
  )
  const investLifecycle = usePreparedOrderLifecycle({
    onSuccess: onInvestExecutionSuccess,
  })
  const onRebalanceExecutionSuccess = useCallback(
    async (order: { investmentId: string }) => {
      await queryClient.invalidateQueries({
        queryKey: trpc.portfolio.getInvestmentPage.queryKey({
          investmentId: order.investmentId,
        }),
      })

      setIsRebalanceDialogOpen(false)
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
  const confirmExecutionBlockedReason = useMemo(() => {
    if (!account.canMutate) {
      return 'Read-only view mode is active. Close view mode to execute orders.'
    }
    if (auth.isLoading) return 'Checking verification…'
    if (!auth.isLoggedIn) {
      return 'Verify your connected wallet to execute orders.'
    }
    return null
  }, [account.canMutate, auth.isLoading, auth.isLoggedIn])

  const isNowQuoteEnabled = useMemo(() => {
    const data = investmentQuery.data
    if (!data) return false
    if (data.investment.status !== 'RUNNING') return false
    if (data.activeOrder) return false
    return data.openOrder?.status === 'SUCCESS'
  }, [investmentQuery.data])

  const nowQuoteQuery = useQuery({
    ...trpc.portfolio.getInvestmentNowQuote.queryOptions({ investmentId }),
    enabled: isNowQuoteEnabled,
    refetchInterval: 60_000,
  })
  const activeOrderId = investmentQuery.data?.activeOrder?.id ?? null
  const activeOrderStatusQuery = useQuery({
    ...trpc.orders.getPersistedSnapshot.queryOptions({
      orderId: activeOrderId ?? 'missing',
    }),
    enabled: Boolean(activeOrderId),
    refetchInterval: (query) => {
      const status = query.state.data?.status
      return status && isTerminalOrderStatus(status) ? false : 2_000
    },
  })

  const executeFromConfirm = useCallback(async () => {
    const state = confirmState
    const data = investmentQuery.data
    if (!state || !data) return

    setExecuteError(null)

    if (confirmExecutionBlockedReason) {
      return
    }

    if (!account.canMutate) {
      setExecuteError(
        presentLocalExecutionError({
          domain: 'AUTH',
          reason: 'VIEW_MODE_READ_ONLY',
          userMessage:
            'Read-only view mode is active. Close view mode to execute orders.',
        }),
      )
      return
    }

    const signerChainType = state.inputs.signerChainType
    if (
      signerChainType !== 'evm' &&
      signerChainType !== 'solana' &&
      signerChainType !== 'near' &&
      signerChainType !== 'webauthn'
    ) {
      setExecuteError(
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
      wallet.statesByChain[signerChainType]?.address ?? null
    if (!connectedAddress) {
      setExecuteError(
        presentLocalExecutionError({
          domain: 'WALLET',
          reason: 'NOT_CONNECTED',
          userMessage: 'Connect your wallet to execute.',
        }),
      )
      return
    }

    const normalizedConnected =
      signerChainType === 'solana' || signerChainType === 'webauthn'
        ? connectedAddress
        : connectedAddress.toLowerCase()
    const normalizedExpected =
      signerChainType === 'solana' || signerChainType === 'webauthn'
        ? state.inputs.signerAddress
        : state.inputs.signerAddress.toLowerCase()

    if (normalizedConnected !== normalizedExpected) {
      setExecuteError(
        presentLocalExecutionError({
          domain: 'WALLET',
          reason: 'CONNECTED_ACCOUNT_MISMATCH',
          userMessage: 'Connected wallet changed. Please review again.',
        }),
      )
      return
    }

    const executionResult = await investLifecycle.start(async () => {
      return await investPreparedExecution.executePreparedOrder({
        userAddress: connectedAddress,
        userChainType: signerChainType,
        prepareDraft: async () =>
          await prepareInvestMutation.mutateAsync({
            investmentId: state.inputs.investmentId ?? data.investment.id,
            funding: state.inputs.funding,
            spendAmount: state.inputs.spendAmount,
            slippageBps: state.inputs.slippageBps,
          }),
        invalidateQueryKeys: [
          trpc.portfolio.getInvestmentPage.queryKey({ investmentId }),
        ],
      })
    })

    if (!executionResult.ok) {
      setExecuteError(executionResult.error)
    }
  }, [
    account.canMutate,
    confirmExecutionBlockedReason,
    confirmState,
    investmentId,
    investLifecycle,
    investmentQuery.data,
    investPreparedExecution,
    prepareInvestMutation,
    trpc.portfolio.getInvestmentPage,
    wallet,
  ])
  const closeInvestConfirmDialog = useCallback(() => {
    if (investLifecycle.isDismissLocked) return
    setConfirmState(null)
    setExecuteError(null)
    investLifecycle.reset()
  }, [investLifecycle])

  useEffect(() => {
    if (!confirmState) return

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      closeInvestConfirmDialog()
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [closeInvestConfirmDialog, confirmState])

  const exitInvestment = useMemo<InvestmentRow | null>(() => {
    const data = investmentQuery.data
    if (!isExitDialogOpen || !data) return null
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
  }, [investmentQuery.data, isExitDialogOpen])

  const closeFlow = useInvestmentCloseFlow({
    investment: exitInvestment,
    detailsQuery: investmentQuery,
    onRequestClose: () => setIsExitDialogOpen(false),
    onCloseOpenSuccess: async ({ investmentId: targetInvestmentId }) => {
      await queryClient.invalidateQueries({
        queryKey: trpc.portfolio.getInvestmentPage.queryKey({
          investmentId: targetInvestmentId,
        }),
      })
    },
    onExecutionSuccess: async ({ investmentId: targetInvestmentId }) => {
      await queryClient.invalidateQueries({
        queryKey: trpc.portfolio.getInvestmentPage.queryKey({
          investmentId: targetInvestmentId,
        }),
      })

      void navigate({
        to: '/portfolio/investments/$id',
        params: { id: targetInvestmentId },
      })
    },
  })
  const intents = closeFlow.intents

  const isInvestmentOwner = useMemo(() => {
    const investmentOwnerAccountId = normalizeAccountId(
      investmentQuery.data?.investment.intentsAccountId,
    )
    const viewerAccountId = normalizeAccountId(intents.intentsAccountId)
    if (!investmentOwnerAccountId || !viewerAccountId) return false
    return investmentOwnerAccountId === viewerAccountId
  }, [
    investmentQuery.data?.investment.intentsAccountId,
    intents.intentsAccountId,
  ])
  const rebalanceInvestment = useMemo<InvestmentRow | null>(() => {
    const data = investmentQuery.data
    if (!isRebalanceDialogOpen || !data) return null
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
  }, [investmentQuery.data, isRebalanceDialogOpen])
  const rebalanceInvestmentId = rebalanceInvestment?.investmentId ?? null
  const canPreviewRebalance =
    isInvestmentOwner &&
    Boolean(rebalanceInvestmentId) &&
    investmentQuery.data?.investment.status === 'RUNNING' &&
    Boolean(investmentQuery.data.investment.openOrderId) &&
    !investmentQuery.data.activeOrder

  const {
    preview: rebalancePreview,
    errorMessage: rebalancePreviewErrorMessage,
    isLoading: isRebalancePreviewLoading,
    reset: resetRebalancePreview,
  } = useRebalancePreview({
    investmentId: rebalanceInvestmentId,
    isOpen: isRebalanceDialogOpen,
    isEligible: canPreviewRebalance,
    slippageBps: 50,
    refreshKey: investmentQuery.dataUpdatedAt,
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
  const rebalanceConfirmDisabledReason = useMemo(() => {
    if (!rebalanceInvestment) return null
    if (!account.canMutate) {
      return 'Read-only view mode is active. Close view mode to manage investments.'
    }
    if (auth.isLoading) return 'Checking verification…'
    if (!auth.isLoggedIn) {
      return 'Verify your connected wallet to manage investments.'
    }
    if (!isInvestmentOwner) {
      return 'Connected wallet does not match the investment owner.'
    }
    if (investmentQuery.isLoading) return 'Loading investment details…'
    if (investmentQuery.error) {
      return presentAppError(investmentQuery.error).message
    }
    if (rebalanceInvestment.status !== 'RUNNING') {
      return 'Only RUNNING investments can be rebalanced.'
    }
    if (!investmentQuery.data?.investment.openOrderId) {
      return 'Investment is missing its open order.'
    }
    if (investmentQuery.data.activeOrder) {
      return 'This investment has an order in progress and cannot be rebalanced yet.'
    }
    return null
  }, [
    account.canMutate,
    auth.isLoading,
    auth.isLoggedIn,
    investmentQuery.data?.activeOrder,
    investmentQuery.data?.investment.openOrderId,
    investmentQuery.error,
    investmentQuery.isLoading,
    isInvestmentOwner,
    rebalanceInvestment,
  ])
  const isRebalanceOrderSubmitting =
    prepareRebalanceMutation.isPending || rebalancePreparedExecution.isPending
  const isSubmittingRebalanceDialog =
    isRebalanceOrderSubmitting || rebalanceLifecycle.isDismissLocked
  const onCloseRebalanceDialog = useCallback(() => {
    if (isSubmittingRebalanceDialog) return
    setIsRebalanceDialogOpen(false)
    resetRebalancePreview()
    setRebalanceError(null)
    rebalanceLifecycleResetRef.current()
  }, [
    isSubmittingRebalanceDialog,
    rebalanceLifecycleResetRef,
    resetRebalancePreview,
  ])

  useEffect(() => {
    if (isInvestmentOwner) return
    if (!isExitDialogOpen) return
    setIsExitDialogOpen(false)
  }, [isExitDialogOpen, isInvestmentOwner])
  useEffect(() => {
    if (isInvestmentOwner) return
    if (!isRebalanceDialogOpen) return
    setIsRebalanceDialogOpen(false)
    resetRebalancePreview()
    setRebalanceError(null)
  }, [isInvestmentOwner, isRebalanceDialogOpen, resetRebalancePreview])
  const onConfirmRebalance = useCallback(async () => {
    if (isSubmittingRebalanceDialog) return
    setRebalanceError(null)

    if (rebalanceConfirmDisabledReason) {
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
      rebalanceInvestment?.investmentId ?? investmentQuery.data?.investment.id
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
          trpc.portfolio.getInvestmentPage.queryKey({ investmentId }),
        ],
      })
    })

    if (!executionResult.ok) {
      setRebalanceError(executionResult.error)
    }
  }, [
    investmentId,
    investmentQuery.data?.investment.id,
    prepareRebalanceMutation,
    rebalanceConfirmDisabledReason,
    rebalanceInvestment?.investmentId,
    rebalanceLifecycle,
    rebalancePreparedExecution,
    trpc.portfolio.getInvestmentPage,
    wallet,
    isSubmittingRebalanceDialog,
  ])

  if (investmentQuery.isPending) {
    return (
      <main className="t-page space-y-6">
        <div className="text-t10">Loading…</div>
      </main>
    )
  }

  if (investmentQuery.error) {
    return (
      <main className="t-page space-y-6">
        <AppErrorPanel error={investmentQuery.error} />
      </main>
    )
  }

  const data = investmentQuery.data
  if (!data) {
    return (
      <main className="t-page space-y-6">
        <div className="text-t10">Not found</div>
      </main>
    )
  }

  const activeOrderStatus = activeOrderStatusQuery.data?.status ?? null
  const shouldShowActiveOrderBanner = Boolean(
    activeOrderId &&
    activeOrderStatus &&
    !isTerminalOrderStatus(activeOrderStatus),
  )
  const shouldShowActiveOrderVerificationError = Boolean(
    activeOrderId &&
    activeOrderStatusQuery.error &&
    !isOrderNotFoundError(activeOrderStatusQuery.error),
  )
  const activeOrderBanner = shouldShowActiveOrderBanner ? (
    <div className="t-panel text-t10">
      Order in progress:{' '}
      <Link to="/orders/$id" params={{ id: activeOrderId! }} className="t-link">
        <Identifier value={activeOrderId} />
      </Link>
    </div>
  ) : shouldShowActiveOrderVerificationError ? (
    <div className="t-panel text-t10 text-muted">
      Unable to load the latest stored order status.
    </div>
  ) : null

  const runningOrder = data.openOrder ?? null
  const lifecycle = data.lifecycle ?? null

  const closeQuoteLegs = useMemo(() => {
    if (data.investment.status === 'CLOSED') {
      return data.closeOrder?.quote.legs ?? []
    }
    if (data.investment.status === 'RUNNING') {
      return nowQuoteQuery.data?.quotePreview.legs ?? []
    }
    return []
  }, [
    data.closeOrder?.quote.legs,
    data.investment.status,
    nowQuoteQuery.data?.quotePreview.legs,
  ])

  const sliced = useMemo(() => {
    if (!runningOrder || !lifecycle) return null
    return sliceComparisonToOpenCloseWindow({
      comparison: data.comparison ?? null,
      performanceStartAt: lifecycle.openAt,
      performanceEndAt: lifecycle.closeAt ?? null,
      orderCreatedAt: runningOrder.createdAt,
    })
  }, [data.comparison, data.performance?.startAt, lifecycle, runningOrder])

  const assetRows = useMemo(() => {
    if (!runningOrder) return []
    return buildInvestmentAssetPerformanceRows({
      legs: runningOrder.quote.legs,
      swapLegs: runningOrder.swapLegs,
      closeQuoteLegs,
      fallbackComponents: data.bucket.components,
    })
  }, [closeQuoteLegs, data.bucket.components, runningOrder])

  const canCopyBucket =
    data.investment.status === 'OPEN' || data.investment.status === 'RUNNING'
  const canCloseInvestment = canCopyBucket && isInvestmentOwner
  const canRebalanceInvestment =
    data.investment.status === 'RUNNING' &&
    isInvestmentOwner &&
    Boolean(data.investment.openOrderId) &&
    !data.activeOrder
  const investmentActionBlockedReason = !account.canMutate
    ? 'Read-only view mode is active. Close view mode to manage investments.'
    : null

  const exitAction = (
    <div className="flex justify-end">
      {canCopyBucket ? (
        <div className="flex flex-col items-end gap-2">
          <span className="inline-flex items-center gap-1">
            <Link
              to="/buckets/$id"
              params={{ id: data.bucketId }}
              className="t-btn t-btn-primary px-2 py-0.5 text-t9"
            >
              COPY
            </Link>
            {canRebalanceInvestment ? (
              <button
                type="button"
                className="t-btn px-3 py-1 text-t10 disabled:cursor-not-allowed disabled:opacity-50"
                aria-label={`Rebalance ${data.bucketName} position`}
                disabled={
                  isSubmittingRebalanceDialog ||
                  Boolean(investmentActionBlockedReason)
                }
                onClick={() => setIsRebalanceDialogOpen(true)}
              >
                REBALANCE
              </button>
            ) : null}
            {canCloseInvestment ? (
              <button
                type="button"
                className="t-btn t-btn-danger px-3 py-1 text-t10 disabled:cursor-not-allowed disabled:opacity-50"
                aria-label={`Exit ${data.bucketName} position`}
                disabled={
                  closeFlow.dialogProps.isSubmitting ||
                  Boolean(investmentActionBlockedReason)
                }
                onClick={() => setIsExitDialogOpen(true)}
              >
                CLOSE
              </button>
            ) : null}
          </span>
          {investmentActionBlockedReason ? (
            <div className="text-right text-t9 text-muted">
              {investmentActionBlockedReason}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
  const rebalanceExecutionState: RebalanceExecutionState | null =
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

  const exitDialog = canCloseInvestment ? (
    <CloseInvestmentDialog {...closeFlow.dialogProps} />
  ) : null
  const rebalanceDialog = canRebalanceInvestment ? (
    <RebalanceInvestmentDialog
      investment={rebalanceInvestment}
      preview={rebalancePreview}
      onClose={onCloseRebalanceDialog}
      onConfirm={onConfirmRebalance}
      isLoading={isRebalancePreviewLoading}
      isSubmitting={isSubmittingRebalanceDialog}
      previewErrorMessage={rebalancePreviewErrorMessage}
      error={rebalanceError ?? rebalanceLifecycle.error}
      confirmDisabledReason={rebalanceConfirmDisabledReason}
      execution={rebalanceExecutionState}
    />
  ) : null

  if (data.investment.status === 'OPEN') {
    return (
      <main className="t-page space-y-6">
        {exitAction}
        {activeOrderBanner}

        <BucketDetail
          bucket={data.bucket}
          readOnly
          headerRight={
            <InlineLoadingIndicator isLoading={investmentQuery.isFetching} />
          }
        />

        <BucketOrderPanel
          investmentId={data.investment.id}
          bucketId={data.bucket.id}
          components={data.bucket.components.map((component) => ({
            assetId: component.assetId,
            weightBps: component.weightBps,
          }))}
          defaultFundingTokenId={data.pageConfig.defaultFundingTokenId}
          defaultSpendAmount={data.pageConfig.defaultSpendAmount}
          defaultSlippageBps={data.pageConfig.defaultSlippageBps}
          postDepositRefreshNonce={postDepositRefreshNonce}
          onOpenDeposit={(prefill) => setDepositPrefill(prefill)}
          onOpenConfirm={(next) => {
            setExecuteError(null)
            investLifecycle.reset()
            setConfirmState(next)
          }}
        />

        {depositPrefill ? (
          <DepositWidget
            key={`deposit:${depositPrefill.originAssetId ?? ''}:${depositPrefill.amount ?? ''}`}
            isOpen
            onDepositSuccess={() =>
              setPostDepositRefreshNonce((prev) => prev + 1)
            }
            onClose={() => setDepositPrefill(null)}
            prefill={depositPrefill}
          />
        ) : null}

        {confirmState ? (
          <div
            className="fixed inset-0 z-[90] flex items-end justify-center bg-ink/40 p-3 sm:items-center"
            onPointerDown={(event) => {
              if (event.target !== event.currentTarget) return
              closeInvestConfirmDialog()
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Confirm order"
              className="w-full max-w-2xl border border-ink bg-paper p-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="text-t12 font-bold">CONFIRM ORDER</div>
                <button
                  type="button"
                  className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={investLifecycle.isDismissLocked}
                  onClick={closeInvestConfirmDialog}
                >
                  ✕
                </button>
              </div>

              <div className="mt-4 space-y-4">
                {investLifecycle.phase === 'IDLE' ||
                investLifecycle.phase === 'SUBMITTING' ? (
                  <>
                    <QuotePreview preview={confirmState.preview} />

                    <button
                      type="button"
                      className="t-btn t-btn-primary w-full disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={
                        prepareInvestMutation.isPending ||
                        investPreparedExecution.isPending ||
                        Boolean(confirmExecutionBlockedReason)
                      }
                      onClick={() => void executeFromConfirm()}
                    >
                      {prepareInvestMutation.isPending ||
                      investPreparedExecution.isPending
                        ? 'Confirming…'
                        : 'Confirm'}
                    </button>

                    {confirmExecutionBlockedReason ? (
                      <div className="t-panel text-muted">
                        {confirmExecutionBlockedReason}
                      </div>
                    ) : null}

                    {(executeError ?? investLifecycle.error) ? (
                      <AppErrorPanel
                        error={executeError ?? investLifecycle.error}
                        className="text-red-700"
                      />
                    ) : null}
                  </>
                ) : (
                  <>
                    <OrderExecutionStatusPanel
                      phase={investLifecycle.phase}
                      status={investLifecycle.status}
                      orderId={investLifecycle.orderId}
                      linkedInvestmentId={investmentId}
                      updatedAt={investLifecycle.updatedAt}
                      isRefreshing={investLifecycle.isRefreshing}
                      error={investLifecycle.error}
                    />
                    {investLifecycle.phase === 'TERMINAL' ? (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="t-btn t-btn-primary"
                          onClick={closeInvestConfirmDialog}
                        >
                          CLOSE
                        </button>
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          </div>
        ) : null}

        {rebalanceDialog}
        {exitDialog}
      </main>
    )
  }

  if (data.investment.status === 'CLOSED' && !runningOrder) {
    return (
      <main className="t-page space-y-6">
        {exitAction}

        <div className="t-panel text-t10 text-muted">
          This draft investment was closed before funding. No execution order
          was created for this investment.
        </div>

        <BucketDetail
          bucket={data.bucket}
          readOnly
          headerRight={
            <InlineLoadingIndicator isLoading={investmentQuery.isFetching} />
          }
        />

        {rebalanceDialog}
        {exitDialog}
      </main>
    )
  }

  if (!runningOrder || !lifecycle) {
    return (
      <main className="t-page space-y-6">
        {exitAction}

        <div className="t-panel text-red-700">
          Investment is missing open order data.
        </div>

        {rebalanceDialog}
        {exitDialog}
      </main>
    )
  }

  const summaryCards = (
    <InvestmentSummaryCards
      investedUsd={data.investedUsd}
      pnlUsd={data.pnlUsd}
      pnlPct={data.pnlPct}
      openAt={lifecycle.openAt}
      closeAt={lifecycle.closeAt}
      openOrderId={data.investment.openOrderId ?? null}
      closeOrderId={data.investment.closeOrderId ?? null}
    />
  )

  const relativeChange = (parseFiniteDecimal(data.pnlPct) ?? 0) / 100
  const headerCloseLabel: 'CLOSE' | 'NOW' = lifecycle.closeAt ? 'CLOSE' : 'NOW'

  return (
    <main className="t-page space-y-6">
      {exitAction}
      {activeOrderBanner}

      <InvestmentAssetBreakdownTable
        bucketName={data.bucketName}
        relativeChange={relativeChange}
        assetRows={assetRows}
        headerCloseLabel={headerCloseLabel}
        headerRight={
          <InlineLoadingIndicator isLoading={investmentQuery.isFetching} />
        }
      />

      {!data.comparison || !sliced ? (
        <div className="t-panel">
          {summaryCards}
          <div className="mt-3 text-t10 text-muted">No performance data</div>
        </div>
      ) : (
        <PerformanceChart
          title="PERFORMANCE (OPEN = 1.00)"
          topContent={summaryCards}
          range={sliced.range}
          interval={data.comparison.interval}
          onRangeChange={() => undefined}
          showRangeControls={false}
          bucketLabel={data.bucketName}
          bucketPoints={sliced.bucket}
          benchmarkSeries={sliced.benchmarks}
        />
      )}

      {rebalanceDialog}
      {exitDialog}
    </main>
  )
}
