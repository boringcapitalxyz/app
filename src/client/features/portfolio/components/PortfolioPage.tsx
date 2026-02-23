import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'

import { useIntentsBalances } from '../hooks/useIntentsBalances'
import { ExitInvestmentDialog } from './ExitInvestmentDialog'
import { IntentsBalancesSection } from './IntentsBalancesSection'
import { PnLDashboard } from './PnLDashboard'
import { buildExitSymbolOptions, pickExitToTokenId } from './exitRoutes'
import type {
  ExitInvestmentDialogConfirmArgs,
  ExitSkippedLeg,
  ExitToSymbol,
} from './ExitInvestmentDialog'

import type { InvestmentRow, QuotePreview } from '@/shared/domain/types'
import type { DepositToken } from '@/client/features/deposit'
import { usePreparedOrderExecution } from '@/client/features/orders/hooks/usePreparedOrderExecution'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useAccount, useWallet } from '@/client/integrations/wallet'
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

export function PortfolioPage() {
  const trpc = useTRPC()
  const account = useAccount()
  const wallet = useWallet()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [exitInvestment, setExitInvestment] = useState<InvestmentRow | null>(
    null,
  )
  const [exitQuoteSymbol, setExitQuoteSymbol] = useState<ExitToSymbol>('USDC')
  const [exitQuotePreview, setExitQuotePreview] = useState<QuotePreview | null>(
    null,
  )
  const [exitQuoteSkippedLegs, setExitQuoteSkippedLegs] = useState<
    Array<ExitSkippedLeg>
  >([])
  const [exitQuoteErrorMessage, setExitQuoteErrorMessage] = useState<
    string | null
  >(null)
  const [isExitQuoteLoading, setIsExitQuoteLoading] = useState(false)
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
  const previewOrderMutation = useMutation({
    ...trpc.orders.preview.mutationOptions(),
  })
  const previewOrderMutateAsync = previewOrderMutation.mutateAsync
  const preparedExecution = usePreparedOrderExecution()

  const closeOpenMutation = useMutation({
    ...trpc.orders.closeOpenInvestment.mutationOptions(),
  })

  const isExitOrderSubmitting =
    prepareExitMutation.isPending || preparedExecution.isPending
  const isClosingOpen = closeOpenMutation.isPending
  const isSubmittingExitDialog = isExitOrderSubmitting || isClosingOpen

  const lastExitInvestmentIdRef = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    // useMutation() results are not referentially stable, so avoid an effect that
    // runs every render and repeatedly calls reset(). Only reset when the
    // selected investment changes.
    const investmentId = exitInvestment?.investmentId ?? null
    if (investmentId === lastExitInvestmentIdRef.current) return
    lastExitInvestmentIdRef.current = investmentId

    setExitErrorMessage(null)
    setExitQuoteSymbol('USDC')
    setExitQuotePreview(null)
    setExitQuoteSkippedLegs([])
    setExitQuoteErrorMessage(null)
    setIsExitQuoteLoading(false)
    prepareExitMutation.reset()
    previewOrderMutation.reset()
    closeOpenMutation.reset()
    preparedExecution.reset()
  }, [
    exitInvestment?.investmentId,
    closeOpenMutation,
    prepareExitMutation,
    previewOrderMutation,
    preparedExecution,
  ])

  useEffect(() => {
    if (!exitInvestment || exitInvestment.status === 'OPEN') {
      setExitQuotePreview(null)
      setExitQuoteSkippedLegs([])
      setExitQuoteErrorMessage(null)
      setIsExitQuoteLoading(false)
      return
    }

    const userAddress = wallet.state.address
    const walletChain = wallet.state.chainType
    const isSupportedChain =
      walletChain === 'near' ||
      walletChain === 'evm' ||
      walletChain === 'solana' ||
      walletChain === 'webauthn'
    if (!userAddress || !walletChain || !isSupportedChain) {
      setExitQuotePreview(null)
      setExitQuoteSkippedLegs([])
      setExitQuoteErrorMessage(null)
      setIsExitQuoteLoading(false)
      return
    }

    const exitToTokenId = pickExitToTokenId({
      tokens: exitTokenUniverse,
      exitToSymbol: exitQuoteSymbol,
      walletChainType: wallet.state.chainType,
      walletNetwork: wallet.state.network,
    })
    if (!exitToTokenId) {
      setExitQuotePreview(null)
      setExitQuoteSkippedLegs([])
      setExitQuoteErrorMessage(null)
      setIsExitQuoteLoading(false)
      return
    }

    if (exitDetailsQuery.isLoading) {
      setExitQuotePreview(null)
      setExitQuoteSkippedLegs([])
      setExitQuoteErrorMessage(null)
      setIsExitQuoteLoading(true)
      return
    }
    const details = exitDetailsQuery.data
    if (!details) {
      setExitQuotePreview(null)
      setExitQuoteSkippedLegs([])
      setExitQuoteErrorMessage(null)
      setIsExitQuoteLoading(false)
      return
    }

    if (
      details.investment.pendingOrderId ||
      details.investment.status !== 'RUNNING'
    ) {
      setExitQuotePreview(null)
      setExitQuoteSkippedLegs([])
      setExitQuoteErrorMessage(null)
      setIsExitQuoteLoading(false)
      return
    }

    if (!details.openOrder || details.openOrder.status !== 'SUCCESS') {
      setExitQuotePreview(null)
      setExitQuoteSkippedLegs([])
      setExitQuoteErrorMessage(null)
      setIsExitQuoteLoading(false)
      return
    }

    let cancelled = false
    setIsExitQuoteLoading(true)
    setExitQuoteErrorMessage(null)

    previewOrderMutateAsync({
      kind: 'EXIT',
      investmentId: exitInvestment.investmentId,
      exitToTokenId,
      slippageBps: 50,
      userAddress,
      userChainType: walletChain,
    })
      .then((previewResult) => {
        if (cancelled) return
        if (previewResult.kind !== 'EXIT') {
          setExitQuotePreview(null)
          setExitQuoteSkippedLegs([])
          setExitQuoteErrorMessage('Unexpected preview response kind.')
          return
        }
        setExitQuotePreview(previewResult.quotePreview)
        setExitQuoteSkippedLegs(previewResult.skippedLegs)
        setExitQuoteErrorMessage(null)
      })
      .catch((err) => {
        if (cancelled) return
        const msg = err instanceof Error ? err.message : String(err)
        setExitQuotePreview(null)
        setExitQuoteSkippedLegs([])
        setExitQuoteErrorMessage(msg)
      })
      .finally(() => {
        if (cancelled) return
        setIsExitQuoteLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [
    exitDetailsQuery.data,
    exitDetailsQuery.isLoading,
    exitInvestment,
    exitQuoteSymbol,
    exitTokenUniverse,
    previewOrderMutateAsync,
    wallet.state.address,
    wallet.state.chainType,
    wallet.state.network,
  ])

  const exitSymbolOptions = useMemo(
    () => buildExitSymbolOptions(exitTokenUniverse),
    [exitTokenUniverse],
  )

  const exitConfirmDisabledReason = useMemo(() => {
    if (!exitInvestment) return null

    if (!account.canMutate) {
      return 'Read-only view mode is active. Exit view mode to manage investments.'
    }

    if (!wallet.state.address || !wallet.state.chainType) {
      return 'Connect your wallet to continue.'
    }

    const supported =
      wallet.state.chainType === 'near' ||
      wallet.state.chainType === 'evm' ||
      wallet.state.chainType === 'solana' ||
      wallet.state.chainType === 'webauthn'
    if (!supported) {
      return 'Managing investments is supported only for NEAR/EVM/Solana/Passkey wallets.'
    }

    if (!intents.intentsAccountId) {
      return 'Unable to derive Intents account ID for the connected wallet.'
    }

    if (exitDetailsQuery.isLoading) return 'Loading investment details…'
    if (exitDetailsQuery.error) return exitDetailsQuery.error.message

    if (exitInvestment.status === 'OPEN') {
      const investment = exitDetailsQuery.data?.investment
      if (!investment) return 'Investment not found.'
      if (investment.pendingOrderId) {
        return 'This investment has an order in progress and cannot be closed yet.'
      }
      if (investment.status !== 'OPEN') {
        return 'Investment status changed. Refresh and try again.'
      }
      return null
    }

    const detailsInvestment = exitDetailsQuery.data?.investment
    if (!detailsInvestment) return 'Investment not found.'
    if (detailsInvestment.pendingOrderId) {
      return 'This investment has an order in progress and cannot be exited yet.'
    }
    if (detailsInvestment.status !== 'RUNNING') {
      return 'Investment status changed. Refresh and try again.'
    }

    if (!exitOrder) return 'Investment not found.'
    if (exitOrder.status !== 'SUCCESS') {
      return 'Only successful investments can be exited.'
    }

    if (exitRequirements.hasMissingAmounts) {
      return 'Exit is not available for this investment (missing executed token amounts).'
    }

    if (exitRequirements.requiredByTokenId.size === 0) {
      return 'Exit is not available for this investment (no non-zero legs).'
    }

    if (exitTokenCatalogQuery.isLoading && exitSymbolOptions.length === 0) {
      return 'Loading exit routes…'
    }

    if (exitSymbolOptions.length === 0) {
      return 'No supported USDC/USDT exit route is available for your wallet chain. We prioritize your connected chain, then NEAR.'
    }

    if (intents.isLoading) return 'Loading Intents balances…'
    if (intents.errorMessage) return intents.errorMessage
    if (isLoadingExitRequiredBalances) return 'Loading exit balance checks…'
    if (exitRequiredBalancesErrorMessage)
      return exitRequiredBalancesErrorMessage

    for (const [tokenId, requiredBase] of exitRequirements.requiredByTokenId) {
      const raw = Object.hasOwn(exitRequiredBalancesByTokenId, tokenId)
        ? exitRequiredBalancesByTokenId[tokenId]
        : Object.hasOwn(intents.balancesByTokenId, tokenId)
          ? intents.balancesByTokenId[tokenId]
          : '0'
      let availableBase = 0n
      try {
        availableBase = BigInt(raw)
      } catch {
        availableBase = 0n
      }

      if (availableBase < requiredBase) {
        const label = exitRequirements.labelByTokenId.get(tokenId) ?? tokenId
        return `Insufficient ${label} balance in Intents to exit this position.`
      }
    }

    return null
  }, [
    account.canMutate,
    exitDetailsQuery.data,
    exitDetailsQuery.error,
    exitDetailsQuery.isLoading,
    exitInvestment,
    exitOrder,
    exitRequirements.hasMissingAmounts,
    exitRequirements.labelByTokenId,
    exitRequirements.requiredByTokenId,
    exitRequiredBalancesByTokenId,
    exitRequiredBalancesErrorMessage,
    exitSymbolOptions.length,
    exitTokenCatalogQuery.isLoading,
    isLoadingExitRequiredBalances,
    intents.balancesByTokenId,
    intents.errorMessage,
    intents.intentsAccountId,
    intents.isLoading,
    wallet.state.address,
    wallet.state.chainType,
  ])

  const onCloseExitDialog = useCallback(() => {
    if (isSubmittingExitDialog) return
    setExitInvestment(null)
    setExitQuotePreview(null)
    setExitQuoteSkippedLegs([])
    setExitQuoteErrorMessage(null)
    setExitErrorMessage(null)
  }, [isSubmittingExitDialog])

  const onConfirmExit = useCallback(
    async (args: ExitInvestmentDialogConfirmArgs) => {
      if (isSubmittingExitDialog) return
      setExitErrorMessage(null)

      if (!account.canMutate) {
        setExitErrorMessage(
          'Read-only view mode is active. Exit view mode to manage investments.',
        )
        return
      }

      const userAddress = wallet.state.address
      const walletChain = wallet.state.chainType
      if (!userAddress || !walletChain) {
        setExitErrorMessage('Connect your wallet to continue.')
        return
      }

      if (
        walletChain !== 'near' &&
        walletChain !== 'evm' &&
        walletChain !== 'solana' &&
        walletChain !== 'webauthn'
      ) {
        setExitErrorMessage(
          'Managing investments is supported only for NEAR/EVM/Solana/Passkey wallets.',
        )
        return
      }

      const intentsAccountId = intents.intentsAccountId
      if (!intentsAccountId) {
        setExitErrorMessage(
          'Unable to derive Intents account ID for the connected wallet.',
        )
        return
      }

      if (args.intent === 'CLOSE_OPEN') {
        try {
          await closeOpenMutation.mutateAsync({
            investmentId: args.investment.investmentId,
            userAddress,
            userChainType: walletChain,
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

      try {
        const details =
          exitDetailsQuery.data ??
          (await exitDetailsQuery.refetch().then((r) => r.data))

        const order = details?.openOrder ?? null
        if (!order) {
          throw new Error('Unable to load investment details.')
        }

        const exitToTokenId = pickExitToTokenId({
          tokens: exitTokenUniverse,
          exitToSymbol: args.exitToSymbol,
          walletChainType: wallet.state.chainType,
          walletNetwork: wallet.state.network,
        })

        if (!exitToTokenId) {
          throw new Error(
            `No ${args.exitToSymbol} exit route is currently available for your wallet chain.`,
          )
        }

        const finalizedOrder = await preparedExecution.executePreparedOrder({
          userAddress,
          userChainType: walletChain,
          prepareDraft: async () =>
            await prepareExitMutation.mutateAsync({
              investmentId: args.investment.investmentId,
              exitToTokenId,
              slippageBps: 50,
              userAddress,
              userChainType: walletChain,
            }),
        })

        setExitInvestment(null)
        navigate({ to: '/orders/$id', params: { id: finalizedOrder.id } })
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        setExitErrorMessage(msg)
      }
    },
    [
      account.canMutate,
      closeOpenMutation,
      exitDetailsQuery,
      exitTokenUniverse,
      intents.intentsAccountId,
      isSubmittingExitDialog,
      navigate,
      prepareExitMutation,
      preparedExecution,
      queryClient,
      trpc,
      wallet,
    ],
  )

  const investmentsQuery = useQuery({
    ...trpc.portfolio.listInvestments.queryOptions({
      intentsAccountId: intents.intentsAccountId ?? 'missing',
      limit: 25,
    }),
    enabled: Boolean(intents.intentsAccountId),
  })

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

  const benchmarksQuery = useQuery(
    trpc.portfolio.getBenchmarks.queryOptions(benchmarkQueryInput),
  )

  const snapshotQuery = useQuery({
    ...trpc.portfolio.getSnapshot.queryOptions({
      intentsAccountId: intents.intentsAccountId ?? 'missing',
    }),
    enabled: Boolean(intents.intentsAccountId),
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

  return (
    <main className="t-page space-y-6">
      <IntentsBalancesSection intents={intents} />

      {exportErrorMessage ? (
        <div className="t-panel text-red-700">{exportErrorMessage}</div>
      ) : null}

      {isDashboardUpdating && !isInitialDashboardLoad && !error ? (
        <div className="text-t9 text-muted">Updating…</div>
      ) : null}

      {isInitialDashboardLoad ? (
        <div className="text-t10">Loading…</div>
      ) : error ? (
        <div className="t-panel text-red-700">{error.message}</div>
      ) : (
        <PnLDashboard
          benchmarks={benchmarksQuery.data}
          benchmarkInterval={benchmarkQueryInput.interval}
          investments={investmentsQuery.data ?? []}
          holdings={snapshotQuery.data?.holdings ?? []}
          pnlSummary={snapshotQuery.data?.pnl ?? null}
          intentsAccountId={intents.intentsAccountId}
          onExportHistoryCsv={onExportHistoryCsv}
          isExporting={false}
          onExitInvestment={(investment) => {
            setExitInvestment(investment)
          }}
        />
      )}

      <ExitInvestmentDialog
        investment={exitInvestment}
        onClose={onCloseExitDialog}
        onConfirm={onConfirmExit}
        symbolOptions={exitSymbolOptions}
        onExitToSymbolChange={setExitQuoteSymbol}
        isQuoteLoading={isExitQuoteLoading}
        quoteErrorMessage={exitQuoteErrorMessage}
        exitQuotePreview={exitQuotePreview}
        skippedLegs={exitQuoteSkippedLegs}
        isSubmitting={isSubmittingExitDialog}
        errorMessage={exitErrorMessage}
        confirmDisabledReason={exitConfirmDisabledReason}
      />
    </main>
  )
}
