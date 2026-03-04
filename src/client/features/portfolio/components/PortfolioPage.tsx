import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'

import { useCloseEligibility } from '../hooks/useCloseEligibility'
import { useCloseQuotePreview } from '../hooks/useCloseQuotePreview'
import { useIntentsBalances } from '../hooks/useIntentsBalances'
import { CloseInvestmentDialog } from './CloseInvestmentDialog'
import { IntentsBalancesSection } from './IntentsBalancesSection'
import { PnLDashboard } from './PnLDashboard'
import { buildCloseSymbolOptions, pickCloseToTokenId } from './closeRoutes'
import type {
  CloseInvestmentDialogConfirmArgs,
  CloseInvestmentDialogExecutionState,
  CloseToSymbol,
} from './CloseInvestmentDialog'

import type { Bucket, InvestmentRow } from '@/shared/domain/types'
import type { DepositToken } from '@/client/features/deposit'
import type { TokenSymbolDetail } from '@/client/ui/components/TableCells'
import { usePreparedOrderLifecycle } from '@/client/features/orders/hooks/usePreparedOrderLifecycle'
import { usePreparedOrderExecution } from '@/client/features/orders/hooks/usePreparedOrderExecution'
import { useAppAuth } from '@/client/integrations/auth/useAppAuth'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useAccount, useWallet } from '@/client/integrations/wallet'
import { InlineLoadingIndicator } from '@/client/ui/components/InlineLoadingIndicator'
import { useLatestRef } from '@/client/ui/lib/useLatestRef'
import { formatShortId, formatUtcYMD } from '@/shared/format'
import { DAY_MS } from '@/shared/time'

function sanitizeCsvCell(value: string): string {
  const needsQuote = /[,"\n\r]/.test(value)
  if (!needsQuote) return value
  return `"${value.replaceAll('"', '""')}"`
}

function sanitizeFilenamePart(value: string): string {
  return value.replaceAll(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 80)
}

function getBucketCompositionById(
  buckets: Array<Bucket>,
): Map<string, Array<TokenSymbolDetail>> {
  return new Map(
    buckets.map((bucket) => [
      bucket.id,
      bucket.components.map((component) => ({
        symbol: component.token?.symbol ?? component.assetId,
        icon: component.token?.icon,
      })),
    ]),
  )
}

export function PortfolioPage() {
  const trpc = useTRPC()
  const account = useAccount()
  const wallet = useWallet()
  const auth = useAppAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [exitInvestment, setExitInvestment] = useState<InvestmentRow | null>(
    null,
  )
  const [closeQuoteSymbol, setCloseQuoteSymbol] =
    useState<CloseToSymbol>('USDC')
  const [exitErrorMessage, setExitErrorMessage] = useState<string | null>(null)
  const [exportErrorMessage, setExportErrorMessage] = useState<string | null>(
    null,
  )

  const exitDetailsQuery = useQuery({
    ...trpc.portfolio.getInvestmentPage.queryOptions({
      investmentId: exitInvestment?.investmentId ?? 'missing',
    }),
    enabled: Boolean(exitInvestment?.investmentId),
  })

  const exitOrder = exitDetailsQuery.data?.openOrder ?? null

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

  const intents = useIntentsBalances({ tokenSource: 'owned' })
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

  const exitRequiredTokenIds = useMemo(() => {
    const out = Array.from(exitRequirements.requiredByTokenId.keys()).filter(
      Boolean,
    )
    out.sort((a, b) => a.localeCompare(b))
    return out
  }, [exitRequirements.requiredByTokenId])

  const exitRequiredTokenIdChunks = useMemo(() => {
    const out: Array<Array<string>> = []
    for (let i = 0; i < exitRequiredTokenIds.length; i += 50) {
      out.push(exitRequiredTokenIds.slice(i, i + 50))
    }
    return out
  }, [exitRequiredTokenIds])

  const exitRequiredBalancesQueries = useQueries({
    queries: exitRequiredTokenIdChunks.map((chunk) => ({
      ...trpc.wallet.getIntentsTokenBalances.queryOptions({
        intentsAccountId: intents.intentsAccountId ?? 'missing',
        tokenIds: chunk.length > 0 ? chunk : ['missing'],
      }),
      enabled:
        Boolean(exitInvestment?.investmentId) &&
        Boolean(intents.intentsAccountId) &&
        chunk.length > 0,
    })),
  })

  const exitRequiredBalancesByTokenId = useMemo(() => {
    const out: Record<string, string> = {}
    for (const q of exitRequiredBalancesQueries) {
      const balances = q.data?.balances
      if (!balances) continue
      Object.assign(out, balances)
    }
    return out
  }, [exitRequiredBalancesQueries])

  const exitRequiredBalancesErrorMessage = useMemo(() => {
    const queryError = exitRequiredBalancesQueries.find((q) => q.isError)?.error
    if (queryError) {
      return queryError instanceof Error
        ? queryError.message
        : String(queryError)
    }

    for (const q of exitRequiredBalancesQueries) {
      const dataError = q.data?.errors[0]
      if (!dataError) continue
      return dataError.message
    }

    return null
  }, [exitRequiredBalancesQueries])

  const isLoadingExitRequiredBalances =
    exitRequiredTokenIds.length > 0 &&
    exitRequiredBalancesQueries.some((q) => q.isLoading)

  const prepareExitMutation = useMutation({
    ...trpc.orders.prepareExit.mutationOptions(),
  })
  const preparedExecution = usePreparedOrderExecution()
  const onExitExecutionSuccess = useCallback(
    async (order: { investmentId: string; intentsAccountId: string }) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: trpc.portfolio.listInvestments.queryKey({
            intentsAccountId: order.intentsAccountId,
            limit: 25,
          }),
        }),
        queryClient.invalidateQueries({
          queryKey: trpc.portfolio.getSnapshot.queryKey({
            intentsAccountId: order.intentsAccountId,
          }),
        }),
        queryClient.invalidateQueries({
          queryKey: trpc.portfolio.getInvestmentPage.queryKey({
            investmentId: order.investmentId,
          }),
        }),
      ])

      setExitInvestment(null)
      setExitErrorMessage(null)
      void navigate({
        to: '/portfolio/investments/$id',
        params: { id: order.investmentId },
      })
    },
    [
      navigate,
      queryClient,
      trpc.portfolio.getInvestmentPage,
      trpc.portfolio.getSnapshot,
      trpc.portfolio.listInvestments,
    ],
  )
  const exitLifecycle = usePreparedOrderLifecycle({
    onSuccess: onExitExecutionSuccess,
  })

  const closeOpenMutation = useMutation({
    ...trpc.orders.closeOpenInvestment.mutationOptions(),
  })
  const prepareExitResetRef = useLatestRef(prepareExitMutation.reset)
  const closeOpenResetRef = useLatestRef(closeOpenMutation.reset)
  const preparedExecutionResetRef = useLatestRef(preparedExecution.reset)
  const exitLifecycleResetRef = useLatestRef(exitLifecycle.reset)

  const isExitOrderSubmitting =
    prepareExitMutation.isPending || preparedExecution.isPending
  const isClosingOpen = closeOpenMutation.isPending
  const isSubmittingExitDialog =
    isExitOrderSubmitting || isClosingOpen || exitLifecycle.isDismissLocked

  const exitInvestmentId = exitInvestment?.investmentId ?? null
  const exitInvestmentStatus = exitInvestment?.status ?? null
  const walletAddress = wallet.state.address
  const walletChain = wallet.state.chainType
  const walletNetwork = wallet.state.network
  const hasExitDetails = Boolean(exitDetailsQuery.data)
  const exitDetailsInvestment = exitDetailsQuery.data?.investment ?? null
  const exitDetailsStatus = exitDetailsQuery.data?.investment.status ?? null
  const exitDetailsPendingOrderId =
    exitDetailsQuery.data?.investment.pendingOrderId ?? null
  const exitOpenOrderStatus = exitDetailsQuery.data?.openOrder?.status ?? null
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
    isExitDetailsLoading: exitDetailsQuery.isLoading,
    hasExitDetails,
    exitDetailsPendingOrderId,
    exitDetailsStatus,
    exitOpenOrderStatus,
    exitDetailsUpdatedAt: exitDetailsQuery.dataUpdatedAt,
  })

  const lastExitInvestmentIdRef = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    // useMutation() results are not referentially stable, so avoid an effect that
    // runs every render and repeatedly calls reset(). Only reset when the
    // selected investment changes.
    const investmentId = exitInvestmentId
    if (investmentId === lastExitInvestmentIdRef.current) return
    lastExitInvestmentIdRef.current = investmentId

    setExitErrorMessage(null)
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
    isExitDetailsLoading: exitDetailsQuery.isLoading,
    exitDetailsErrorMessage: exitDetailsQuery.error?.message ?? null,
    detailsInvestment: exitDetailsInvestment,
    exitOrderStatus: exitOrder?.status ?? null,
    hasMissingAmounts: exitRequirements.hasMissingAmounts,
    requiredByTokenId: exitRequirements.requiredByTokenId,
    labelByTokenId: exitRequirements.labelByTokenId,
    exitSymbolOptionsCount: exitSymbolOptions.length,
    isExitTokenCatalogLoading: exitTokenCatalogQuery.isLoading,
    isIntentsLoading: intents.isLoading,
    intentsErrorMessage: intents.errorMessage,
    isLoadingExitRequiredBalances,
    exitRequiredBalancesErrorMessage,
    exitRequiredBalancesByTokenId,
    intentsBalancesByTokenId: intents.balancesByTokenId,
  })

  const onCloseExitDialog = useCallback(() => {
    if (isSubmittingExitDialog) return
    setExitInvestment(null)
    resetExitQuotePreview()
    setExitErrorMessage(null)
    exitLifecycleResetRef.current()
  }, [exitLifecycleResetRef, isSubmittingExitDialog, resetExitQuotePreview])

  const onConfirmClose = useCallback(
    async (args: CloseInvestmentDialogConfirmArgs) => {
      if (isSubmittingExitDialog) return
      setExitErrorMessage(null)

      const executionContext = resolveExecutionContext()
      if (!executionContext.ok) {
        setExitErrorMessage(executionContext.reason)
        return
      }

      const {
        intentsAccountId,
        userAddress,
        walletChain: executionWalletChain,
      } = executionContext

      if (args.intent === 'EXIT' && exitConfirmDisabledReason) {
        setExitErrorMessage(exitConfirmDisabledReason)
        return
      }

      if (args.intent === 'CLOSE_OPEN') {
        try {
          await closeOpenMutation.mutateAsync({
            investmentId: args.investment.investmentId,
          })

          await Promise.all([
            queryClient.invalidateQueries({
              queryKey: trpc.portfolio.listInvestments.queryKey({
                intentsAccountId,
                limit: 25,
              }),
            }),
            queryClient.invalidateQueries({
              queryKey: trpc.portfolio.getSnapshot.queryKey({
                intentsAccountId,
              }),
            }),
          ])

          setExitInvestment(null)
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          setExitErrorMessage(msg)
        }
        return
      }

      const details =
        exitDetailsQuery.data ??
        (await exitDetailsQuery.refetch().then((r) => r.data))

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
        return await preparedExecution.executePreparedOrder({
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
      exitDetailsQuery,
      exitConfirmDisabledReason,
      exitLifecycle,
      exitTokenUniverse,
      isSubmittingExitDialog,
      prepareExitMutation,
      preparedExecution,
      queryClient,
      resolveExecutionContext,
      trpc,
      walletNetwork,
    ],
  )

  const investmentsQuery = useQuery({
    ...trpc.portfolio.listInvestments.queryOptions({
      intentsAccountId: intents.intentsAccountId ?? 'missing',
      limit: 25,
    }),
    enabled: Boolean(intents.intentsAccountId),
    refetchInterval: 60_000,
  })
  const bucketsQuery = useQuery(trpc.buckets.list.queryOptions())
  const bucketCompositionById = useMemo(
    () => getBucketCompositionById(bucketsQuery.data ?? []),
    [bucketsQuery.data],
  )

  const benchmarkQueryInput = useMemo(() => {
    const rows = (investmentsQuery.data ?? []).filter(
      (row) => row.status === 'RUNNING' || row.status === 'CLOSED',
    )

    if (rows.length === 0) {
      return { days: 365, interval: 'day' as const }
    }

    const nowMs = Date.now()
    let startMs = Number.POSITIVE_INFINITY
    let endMs = Number.NEGATIVE_INFINITY

    for (const row of rows) {
      const openedAtMs = (row.openAt ?? row.createdAt).getTime()
      const closedAtMs = (row.closeAt ?? new Date(nowMs)).getTime()
      if (!Number.isFinite(openedAtMs) || !Number.isFinite(closedAtMs)) {
        continue
      }

      if (openedAtMs < startMs) startMs = openedAtMs
      if (closedAtMs > endMs) endMs = closedAtMs
    }

    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
      return { days: 365, interval: 'day' as const }
    }

    const spanMs = Math.max(0, endMs - startMs)
    const days = Math.max(1, Math.min(365, Math.ceil(spanMs / DAY_MS) + 1))
    const interval = days < 90 ? 'hour' : 'day'
    return { days, interval } as const
  }, [investmentsQuery.data])

  const benchmarksQuery = useQuery({
    ...trpc.portfolio.getBenchmarks.queryOptions(benchmarkQueryInput),
    refetchInterval: 60_000,
  })

  const snapshotQuery = useQuery({
    ...trpc.portfolio.getSnapshot.queryOptions({
      intentsAccountId: intents.intentsAccountId ?? 'missing',
    }),
    enabled: Boolean(intents.intentsAccountId),
    refetchInterval: 60_000,
  })

  const hasIntentsAccount = Boolean(intents.intentsAccountId)
  const isInitialDashboardLoad =
    benchmarksQuery.isPending ||
    (hasIntentsAccount && investmentsQuery.isPending) ||
    (hasIntentsAccount && snapshotQuery.isPending)
  const isDashboardUpdating =
    benchmarksQuery.isFetching ||
    investmentsQuery.isFetching ||
    snapshotQuery.isFetching
  const error =
    benchmarksQuery.error ||
    (!investmentsQuery.data ? investmentsQuery.error : null) ||
    (!snapshotQuery.data ? snapshotQuery.error : null)

  const onExportHistoryCsv = useCallback(() => {
    if (!intents.intentsAccountId) return

    setExportErrorMessage(null)

    try {
      const investments = investmentsQuery.data ?? []
      const lines = [
        'BUCKET,BOUGHT,STATUS,INVESTED (USD),VALUE (USD),PnL (USD),PnL %,ORDER',
      ]

      for (const row of investments) {
        lines.push(
          [
            sanitizeCsvCell(row.bucketName),
            sanitizeCsvCell(formatUtcYMD(row.createdAt)),
            sanitizeCsvCell(row.status),
            sanitizeCsvCell(`$${row.investedUsd}`),
            sanitizeCsvCell(`$${row.valueUsd}`),
            sanitizeCsvCell(`$${row.pnlUsd}`),
            sanitizeCsvCell(`${row.pnlPct}%`),
            sanitizeCsvCell(formatShortId(row.investmentId)),
          ].join(','),
        )
      }

      const today = new Date().toISOString().slice(0, 10)
      const filename = `bucket_investments_${sanitizeFilenamePart(
        intents.intentsAccountId,
      )}_${today}.csv`
      const csv = `${lines.join('\n')}\n`

      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      a.style.display = 'none'
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setExportErrorMessage(msg)
    }
  }, [intents.intentsAccountId, investmentsQuery.data])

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

  return (
    <main className="t-page space-y-6">
      <IntentsBalancesSection intents={intents} />

      {exportErrorMessage ? (
        <div className="t-panel text-red-700">{exportErrorMessage}</div>
      ) : null}

      {error ? (
        <div className="t-panel text-red-700">{error.message}</div>
      ) : (
        <PnLDashboard
          benchmarks={benchmarksQuery.data ?? { btc: [], sp500: [], gold: [] }}
          benchmarkInterval={benchmarkQueryInput.interval}
          investments={investmentsQuery.data ?? []}
          bucketCompositionById={bucketCompositionById}
          holdings={snapshotQuery.data?.holdings ?? []}
          pnlSummary={snapshotQuery.data?.pnl ?? null}
          asOf={snapshotQuery.data?.asOf ?? null}
          intentsAccountId={intents.intentsAccountId}
          isInitialLoad={isInitialDashboardLoad}
          onExportHistoryCsv={onExportHistoryCsv}
          isExporting={false}
          headerRight={
            <InlineLoadingIndicator
              isLoading={isDashboardUpdating && !isInitialDashboardLoad}
            />
          }
          onCloseInvestment={(investment) => {
            setExitInvestment(investment)
          }}
        />
      )}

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
    </main>
  )
}
