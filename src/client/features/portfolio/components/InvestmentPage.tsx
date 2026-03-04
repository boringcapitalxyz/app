import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useCloseEligibility } from '../hooks/useCloseEligibility'
import { useCloseQuotePreview } from '../hooks/useCloseQuotePreview'
import { useIntentsBalances } from '../hooks/useIntentsBalances'
import { InvestmentAssetBreakdownTable } from './InvestmentAssetBreakdownTable'
import { InvestmentSummaryCards } from './InvestmentSummaryCards'
import {
  buildInvestmentAssetPerformanceRows,
  sliceComparisonToOpenCloseWindow,
} from './investmentPerformance'
import { buildCloseSymbolOptions, pickCloseToTokenId } from './closeRoutes'
import { CloseInvestmentDialog } from './CloseInvestmentDialog'
import type {
  CloseInvestmentDialogConfirmArgs,
  CloseInvestmentDialogExecutionState,
  CloseToSymbol,
} from './CloseInvestmentDialog'

import type { DepositToken } from '@/client/features/deposit'
import type { ChainType } from '@/client/integrations/wallet'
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
import { useTRPC } from '@/client/integrations/trpc/react'
import { useAccount, useWallet } from '@/client/integrations/wallet'
import { Identifier } from '@/client/ui/components/Identifier'
import { InlineLoadingIndicator } from '@/client/ui/components/InlineLoadingIndicator'
import { useLatestRef } from '@/client/ui/lib/useLatestRef'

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

function isOrderNotFoundError(err: unknown): boolean {
  if (!err) return false
  const message = err instanceof Error ? err.message : String(err)
  return /order not found/i.test(message)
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
  const [executeError, setExecuteError] = useState<string | null>(null)
  const [isExitDialogOpen, setIsExitDialogOpen] = useState(false)
  const [closeQuoteSymbol, setCloseQuoteSymbol] =
    useState<CloseToSymbol>('USDC')
  const [exitErrorMessage, setExitErrorMessage] = useState<string | null>(null)

  const prepareInvestMutation = useMutation({
    ...trpc.orders.prepareInvest.mutationOptions(),
  })
  const prepareExitMutation = useMutation({
    ...trpc.orders.prepareExit.mutationOptions(),
  })
  const closeOpenMutation = useMutation({
    ...trpc.orders.closeOpenInvestment.mutationOptions(),
  })
  const investPreparedExecution = usePreparedOrderExecution()
  const exitPreparedExecution = usePreparedOrderExecution()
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
  const onExitExecutionSuccess = useCallback(
    async (order: { investmentId: string }) => {
      await queryClient.invalidateQueries({
        queryKey: trpc.portfolio.getInvestmentPage.queryKey({
          investmentId: order.investmentId,
        }),
      })

      setIsExitDialogOpen(false)
      setExitErrorMessage(null)
      void navigate({
        to: '/portfolio/investments/$id',
        params: { id: order.investmentId },
      })
    },
    [navigate, queryClient, trpc.portfolio.getInvestmentPage],
  )
  const exitLifecycle = usePreparedOrderLifecycle({
    onSuccess: onExitExecutionSuccess,
  })
  const prepareExitResetRef = useLatestRef(prepareExitMutation.reset)
  const closeOpenResetRef = useLatestRef(closeOpenMutation.reset)
  const exitPreparedExecutionResetRef = useLatestRef(
    exitPreparedExecution.reset,
  )
  const exitLifecycleResetRef = useLatestRef(exitLifecycle.reset)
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
    if (data.investment.pendingOrderId) return false
    return data.openOrder?.status === 'SUCCESS'
  }, [investmentQuery.data])

  const nowQuoteQuery = useQuery({
    ...trpc.portfolio.getInvestmentNowQuote.queryOptions({ investmentId }),
    enabled: isNowQuoteEnabled,
    refetchInterval: 60_000,
  })
  const pendingOrderId = investmentQuery.data?.investment.pendingOrderId ?? null
  const pendingOrderStatusQuery = useQuery({
    ...trpc.orders.pollStatus.queryOptions({
      orderId: pendingOrderId ?? 'missing',
    }),
    enabled: Boolean(pendingOrderId),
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
      setExecuteError(confirmExecutionBlockedReason)
      return
    }

    if (!account.canMutate) {
      setExecuteError(
        'Read-only view mode is active. Close view mode to execute orders.',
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
        'Execution is currently supported only for EVM, Solana, NEAR, and Passkey wallets.',
      )
      return
    }

    const connectedAddress =
      wallet.statesByChain[signerChainType]?.address ?? null
    if (!connectedAddress) {
      setExecuteError('Connect your wallet to execute.')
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
      setExecuteError('Connected wallet changed. Please review again.')
      return
    }

    const createdOrder = await investLifecycle.start(async () => {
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

    if (!createdOrder) {
      setExecuteError(investLifecycle.errorMessage ?? 'Failed to submit order.')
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

  const exitOrder = investmentQuery.data?.openOrder ?? null

  const exitRequirements = useMemo(() => {
    const requiredByTokenId = new Map<string, bigint>()
    const labelByTokenId = new Map<string, string>()
    let hasMissingAmounts = false

    if (exitOrder) {
      for (const leg of exitOrder.quote.legs) {
        labelByTokenId.set(leg.assetId, leg.token?.symbol ?? leg.assetId)

        const raw = leg.estimatedOutAmount
        if (!raw) {
          hasMissingAmounts = true
          continue
        }

        let amountBase = 0n
        try {
          amountBase = BigInt(raw)
        } catch {
          hasMissingAmounts = true
          continue
        }

        if (amountBase <= 0n) continue
        requiredByTokenId.set(
          leg.assetId,
          (requiredByTokenId.get(leg.assetId) ?? 0n) + amountBase,
        )
      }
    }

    return {
      requiredByTokenId,
      labelByTokenId,
      hasMissingAmounts,
    }
  }, [exitOrder])

  const intents = useIntentsBalances({
    tokenSource: 'owned',
    additionalTokenIds: Array.from(exitRequirements.requiredByTokenId.keys()),
  })
  const exitTokenCatalogQuery = useQuery({
    ...trpc.deposit.tokens.queryOptions(),
    enabled: Boolean(exitInvestment),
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

  const exitInvestmentId = exitInvestment?.investmentId ?? null
  const exitInvestmentStatus = exitInvestment?.status ?? null
  const walletAddress = wallet.state.address
  const walletChain = wallet.state.chainType
  const walletNetwork = wallet.state.network
  const hasExitDetails = Boolean(investmentQuery.data)
  const exitDetailsInvestment = investmentQuery.data?.investment ?? null
  const exitDetailsStatus = investmentQuery.data?.investment.status ?? null
  const exitDetailsPendingOrderId =
    investmentQuery.data?.investment.pendingOrderId ?? null
  const exitOpenOrderStatus = investmentQuery.data?.openOrder?.status ?? null

  const {
    quotePreview: exitQuotePreview,
    skippedLegs: exitQuoteSkippedLegs,
    errorMessage: exitQuoteErrorMessage,
    isLoading: isExitQuoteLoading,
    reset: resetExitQuotePreview,
  } = useCloseQuotePreview({
    exitInvestmentId,
    exitInvestmentStatus,
    closeQuoteSymbol: closeQuoteSymbol,
    exitTokenUniverse,
    walletAddress,
    walletChainType: walletChain,
    walletNetwork,
    isExitDetailsLoading: investmentQuery.isLoading,
    hasExitDetails,
    exitDetailsPendingOrderId,
    exitDetailsStatus,
    exitOpenOrderStatus,
    exitDetailsUpdatedAt: investmentQuery.dataUpdatedAt,
  })

  const lastExitInvestmentIdRef = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    // useMutation() results are not referentially stable, so avoid an effect that
    // runs every render and repeatedly calls reset(). Only reset when the
    // selected investment changes.
    if (exitInvestmentId === lastExitInvestmentIdRef.current) return
    lastExitInvestmentIdRef.current = exitInvestmentId

    setExitErrorMessage(null)
    setCloseQuoteSymbol('USDC')
    resetExitQuotePreview()
    prepareExitResetRef.current()
    closeOpenResetRef.current()
    exitPreparedExecutionResetRef.current()
    exitLifecycleResetRef.current()
  }, [exitInvestmentId, resetExitQuotePreview])

  const exitSymbolOptions = useMemo(
    () => buildCloseSymbolOptions(exitTokenUniverse),
    [exitTokenUniverse],
  )
  const {
    confirmDisabledReason: exitConfirmDisabledReason,
    resolveExecutionContext,
  } = useCloseEligibility({
    canMutate: account.canMutate,
    isAuthLoading: auth.isLoading,
    isLoggedIn: auth.isLoggedIn,
    walletAddress,
    walletChainType: walletChain,
    intentsAccountId: intents.intentsAccountId,
    exitInvestment,
    isExitDetailsLoading: investmentQuery.isLoading,
    exitDetailsErrorMessage: investmentQuery.error?.message ?? null,
    detailsInvestment: exitDetailsInvestment,
    exitOrderStatus: exitOrder?.status ?? null,
    hasMissingAmounts: exitRequirements.hasMissingAmounts,
    requiredByTokenId: exitRequirements.requiredByTokenId,
    labelByTokenId: exitRequirements.labelByTokenId,
    exitSymbolOptionsCount: exitSymbolOptions.length,
    isExitTokenCatalogLoading: exitTokenCatalogQuery.isLoading,
    isIntentsLoading: intents.isLoading,
    intentsErrorMessage: intents.errorMessage,
    isLoadingExitRequiredBalances: false,
    exitRequiredBalancesErrorMessage: null,
    exitRequiredBalancesByTokenId: intents.balancesByTokenId,
    intentsBalancesByTokenId: intents.balancesByTokenId,
  })

  const isExitOrderSubmitting =
    prepareExitMutation.isPending || exitPreparedExecution.isPending
  const isClosingOpen = closeOpenMutation.isPending
  const isSubmittingExitDialog =
    isExitOrderSubmitting || isClosingOpen || exitLifecycle.isDismissLocked

  const onCloseExitDialog = useCallback(() => {
    if (isSubmittingExitDialog) return
    setIsExitDialogOpen(false)
    resetExitQuotePreview()
    setExitErrorMessage(null)
    exitLifecycleResetRef.current()
  }, [exitLifecycleResetRef, isSubmittingExitDialog, resetExitQuotePreview])

  useEffect(() => {
    if (isInvestmentOwner) return
    if (!isExitDialogOpen) return
    setIsExitDialogOpen(false)
    resetExitQuotePreview()
    setExitErrorMessage(null)
  }, [isInvestmentOwner, isExitDialogOpen, resetExitQuotePreview])

  const onConfirmClose = useCallback(
    async (args: CloseInvestmentDialogConfirmArgs) => {
      if (isSubmittingExitDialog) return
      setExitErrorMessage(null)

      const executionContext = resolveExecutionContext()
      if (!executionContext.ok) {
        setExitErrorMessage(executionContext.reason)
        return
      }

      const { userAddress, walletChain: executionWalletChain } =
        executionContext

      if (args.intent === 'EXIT' && exitConfirmDisabledReason) {
        setExitErrorMessage(exitConfirmDisabledReason)
        return
      }

      if (args.intent === 'CLOSE_OPEN') {
        try {
          await closeOpenMutation.mutateAsync({
            investmentId: args.investment.investmentId,
          })

          await queryClient.invalidateQueries({
            queryKey: trpc.portfolio.getInvestmentPage.queryKey({
              investmentId: args.investment.investmentId,
            }),
          })

          setIsExitDialogOpen(false)
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          setExitErrorMessage(msg)
        }
        return
      }

      const details =
        investmentQuery.data ??
        (await investmentQuery.refetch().then((result) => result.data))

      const order = details?.openOrder ?? null
      if (!order) {
        setExitErrorMessage('Unable to load investment details.')
        return
      }

      const exitToTokenId = pickCloseToTokenId({
        tokens: exitTokenUniverse,
        closeToSymbol: args.closeToSymbol,
        walletChainType: executionWalletChain,
        walletNetwork,
      })

      if (!exitToTokenId) {
        setExitErrorMessage(
          `No ${args.closeToSymbol} close route is currently available for your wallet chain.`,
        )
        return
      }

      const createdOrder = await exitLifecycle.start(async () => {
        return await exitPreparedExecution.executePreparedOrder({
          userAddress,
          userChainType: executionWalletChain,
          prepareDraft: async () =>
            await prepareExitMutation.mutateAsync({
              investmentId: args.investment.investmentId,
              exitToTokenId,
              slippageBps: 50,
            }),
        })
      })

      if (!createdOrder) {
        setExitErrorMessage(
          exitLifecycle.errorMessage ?? 'Failed to submit close order.',
        )
      }
    },
    [
      closeOpenMutation,
      exitConfirmDisabledReason,
      exitLifecycle,
      exitTokenUniverse,
      investmentQuery,
      isSubmittingExitDialog,
      prepareExitMutation,
      exitPreparedExecution,
      queryClient,
      resolveExecutionContext,
      trpc,
      walletNetwork,
    ],
  )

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
        <div className="t-panel text-red-700">
          {investmentQuery.error.message}
        </div>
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

  const pendingOrderStatus = pendingOrderStatusQuery.data?.status ?? null
  const shouldShowPendingOrderBanner = Boolean(
    pendingOrderId &&
    pendingOrderStatus &&
    !isTerminalOrderStatus(pendingOrderStatus),
  )
  const shouldShowPendingOrderVerificationError = Boolean(
    pendingOrderId &&
    pendingOrderStatusQuery.error &&
    !isOrderNotFoundError(pendingOrderStatusQuery.error),
  )
  const pendingOrderBanner = shouldShowPendingOrderBanner ? (
    <div className="t-panel text-t10">
      Order in progress:{' '}
      <Link
        to="/orders/$id"
        params={{ id: pendingOrderId! }}
        className="t-link"
      >
        <Identifier value={pendingOrderId} />
      </Link>
    </div>
  ) : shouldShowPendingOrderVerificationError ? (
    <div className="t-panel text-t10 text-muted">
      Unable to verify pending order status.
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

  const exitAction = (
    <div className="flex justify-end">
      {canCopyBucket ? (
        <span className="inline-flex items-center gap-1">
          <Link
            to="/buckets/$id"
            params={{ id: data.bucketId }}
            className="t-btn t-btn-primary px-2 py-0.5 text-t9"
          >
            COPY
          </Link>
          {canCloseInvestment ? (
            <button
              type="button"
              className="t-btn t-btn-danger px-3 py-1 text-t10 disabled:cursor-not-allowed disabled:opacity-50"
              aria-label={`Exit ${data.bucketName} position`}
              disabled={isSubmittingExitDialog}
              onClick={() => setIsExitDialogOpen(true)}
            >
              CLOSE
            </button>
          ) : null}
        </span>
      ) : null}
    </div>
  )

  const exitExecutionState: CloseInvestmentDialogExecutionState | null =
    exitLifecycle.phase === 'IDLE' || exitLifecycle.phase === 'SUBMITTING'
      ? null
      : {
          phase: exitLifecycle.phase,
          orderId: exitLifecycle.orderId,
          status: exitLifecycle.status,
          updatedAt: exitLifecycle.updatedAt,
          isRefreshing: exitLifecycle.isRefreshing,
          errorMessage: exitLifecycle.errorMessage,
          linkedInvestmentId: exitInvestment?.investmentId ?? null,
        }

  const exitDialog = canCloseInvestment ? (
    <CloseInvestmentDialog
      investment={exitInvestment}
      onClose={onCloseExitDialog}
      onConfirm={onConfirmClose}
      symbolOptions={exitSymbolOptions}
      onCloseToSymbolChange={setCloseQuoteSymbol}
      isQuoteLoading={isExitQuoteLoading}
      quoteErrorMessage={exitQuoteErrorMessage}
      closeQuotePreview={exitQuotePreview}
      skippedLegs={exitQuoteSkippedLegs}
      isSubmitting={isSubmittingExitDialog}
      errorMessage={exitErrorMessage ?? exitLifecycle.errorMessage}
      confirmDisabledReason={exitConfirmDisabledReason}
      execution={exitExecutionState}
    />
  ) : null

  if (data.investment.status === 'OPEN') {
    return (
      <main className="t-page space-y-6">
        {exitAction}
        {pendingOrderBanner}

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

                    {executeError || investLifecycle.errorMessage ? (
                      <div className="t-panel text-red-700">
                        {executeError ?? investLifecycle.errorMessage}
                      </div>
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
                      errorMessage={investLifecycle.errorMessage}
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
      {pendingOrderBanner}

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

      {exitDialog}
    </main>
  )
}
