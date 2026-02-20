import { useCallback, useMemo, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { InvestmentAssetBreakdownTable } from './InvestmentAssetBreakdownTable'
import { InvestmentSummaryCards } from './InvestmentSummaryCards'
import { InvestmentViewTable } from './InvestmentViewTable'
import {
  buildInvestmentAssetPerformanceRows,
  sliceComparisonToOpenCloseWindow,
} from './investmentPerformance'

import type { DepositToken } from '@/client/features/deposit'
import type { ChainType } from '@/client/integrations/wallet'
import type { WalletSigningRequest } from '@/client/integrations/wallet/shared/signingRequests'
import type {
  Order,
  QuotePreview as QuotePreviewType,
} from '@/shared/domain/types'
import type { HistoryState } from '@tanstack/react-router'
import { BucketDetail, PerformanceChart } from '@/client/features/buckets'
import { DepositWidget } from '@/client/features/deposit'
import { BucketOrderPanel, QuotePreview } from '@/client/features/orders'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useAccount, useWallet } from '@/client/integrations/wallet'
import { signWalletSigningRequests } from '@/client/integrations/wallet/shared/signingRequests'
import { Identifier } from '@/client/ui/components/Identifier'
import { Modal } from '@/client/ui/components/Modal'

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
  order?: Order
  signingRequests?: Array<{ legIndex: number } & WalletSigningRequest>
}

export function InvestmentPage({ investmentId }: { investmentId: string }) {
  const trpc = useTRPC()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const account = useAccount()
  const wallet = useWallet()

  const investmentQuery = useQuery(
    trpc.portfolio.getInvestmentPage.queryOptions({ investmentId }),
  )

  const [depositPrefill, setDepositPrefill] = useState<{
    originAssetId?: string
    amount?: string
  } | null>(null)
  const [postDepositRefreshNonce, setPostDepositRefreshNonce] = useState(0)
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null)
  const [executeError, setExecuteError] = useState<string | null>(null)

  const confirmMutation = useMutation({
    ...trpc.orders.confirm.mutationOptions(),
  })

  const publishMutation = useMutation({
    ...trpc.intents.publishSignedIntents.mutationOptions(),
  })

  const executeFromConfirm = useCallback(async () => {
    const state = confirmState
    const data = investmentQuery.data
    if (!state || !data) return

    setExecuteError(null)

    if (!account.canMutate) {
      setExecuteError(
        'Read-only view mode is active. Exit view mode to execute orders.',
      )
      return
    }

    if (
      state.inputs.signerChainType !== 'evm' &&
      state.inputs.signerChainType !== 'solana' &&
      state.inputs.signerChainType !== 'near' &&
      state.inputs.signerChainType !== 'webauthn'
    ) {
      setExecuteError(
        'Execution is currently supported only for EVM, Solana, NEAR, and Passkey wallets.',
      )
      return
    }

    const connectedAddress =
      wallet.statesByChain[state.inputs.signerChainType]?.address ?? null
    if (!connectedAddress) {
      setExecuteError('Connect your wallet to execute.')
      return
    }

    const normalizedConnected =
      state.inputs.signerChainType === 'solana' ||
      state.inputs.signerChainType === 'webauthn'
        ? connectedAddress
        : connectedAddress.toLowerCase()
    const normalizedExpected =
      state.inputs.signerChainType === 'solana' ||
      state.inputs.signerChainType === 'webauthn'
        ? state.inputs.signerAddress
        : state.inputs.signerAddress.toLowerCase()

    if (normalizedConnected !== normalizedExpected) {
      setExecuteError('Connected wallet changed. Please review again.')
      return
    }

    try {
      const confirmResult =
        state.order && state.signingRequests
          ? { order: state.order, signingRequests: state.signingRequests }
          : await confirmMutation.mutateAsync({
              investmentId: state.inputs.investmentId ?? data.investment.id,
              funding: state.inputs.funding,
              spendAmount: state.inputs.spendAmount,
              slippageBps: state.inputs.slippageBps,
              userAddress: connectedAddress,
              userChainType: state.inputs.signerChainType,
            })

      if (!state.order || !state.signingRequests) {
        setConfirmState((prev) =>
          prev
            ? {
                ...prev,
                order: confirmResult.order,
                signingRequests: confirmResult.signingRequests,
              }
            : prev,
        )
      }

      const pollStatusQuery = trpc.orders.pollStatus.queryOptions({
        orderId: confirmResult.order.id,
      })
      queryClient.setQueryData<Order>(
        pollStatusQuery.queryKey,
        confirmResult.order,
      )

      const signedMessages = await signWalletSigningRequests(
        wallet,
        confirmResult.signingRequests,
      )

      await publishMutation.mutateAsync({
        user: {
          userAddress: connectedAddress,
          userChainType: state.inputs.signerChainType,
        },
        signedMessages,
        quoteHashes: [],
      })

      void queryClient.invalidateQueries({ queryKey: pollStatusQuery.queryKey })
      void queryClient.prefetchQuery(pollStatusQuery).catch(() => undefined)
      void queryClient.invalidateQueries({
        queryKey: trpc.portfolio.getInvestmentPage.queryKey({ investmentId }),
      })

      setConfirmState(null)
      navigate({
        to: '/orders/$id',
        params: { id: confirmResult.order.id },
        state: { redirectOnSuccessFrom: 'bucket-buy' } as HistoryState,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setExecuteError(msg)
    }
  }, [
    account.canMutate,
    confirmMutation,
    confirmState,
    investmentId,
    investmentQuery.data,
    navigate,
    publishMutation,
    queryClient,
    trpc.orders.pollStatus,
    trpc.portfolio.getInvestmentPage,
    wallet,
  ])

  if (investmentQuery.isPending) {
    return (
      <main className="mt-4 space-y-6">
        <div className="text-t10">Loading…</div>
      </main>
    )
  }

  if (investmentQuery.error) {
    return (
      <main className="mt-4 space-y-6">
        <div className="t-panel text-red-700">
          {investmentQuery.error.message}
        </div>
      </main>
    )
  }

  const data = investmentQuery.data
  if (!data) {
    return (
      <main className="mt-4 space-y-6">
        <div className="text-t10">Not found</div>
      </main>
    )
  }

  const runningOrder = data.openOrder ?? null
  const lifecycle = data.lifecycle ?? null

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
      componentSeries: sliced?.componentSeries ?? [],
      fallbackComponents: data.bucket.components,
    })
  }, [data.bucket.components, runningOrder, sliced?.componentSeries])

  if (data.investment.status === 'OPEN') {
    return (
      <main className="mt-4 space-y-6">
        {investmentQuery.isFetching ? (
          <div className="text-t9 text-muted">Updating…</div>
        ) : null}

        {data.investment.pendingOrderId ? (
          <div className="t-panel text-t10">
            Order in progress:{' '}
            <Link
              to="/orders/$id"
              params={{ id: data.investment.pendingOrderId }}
              className="t-link"
            >
              <Identifier value={data.investment.pendingOrderId} />
            </Link>
          </div>
        ) : null}

        <BucketDetail bucket={data.bucket} readOnly />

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

        <Modal
          isOpen={Boolean(confirmState)}
          title="Confirm order"
          onClose={() => setConfirmState(null)}
          maxWidthClassName="max-w-2xl"
        >
          {confirmState ? (
            <div className="space-y-4">
              <QuotePreview preview={confirmState.preview} />

              <button
                type="button"
                className="t-btn t-btn-primary w-full disabled:cursor-not-allowed disabled:opacity-50"
                disabled={
                  confirmMutation.isPending || publishMutation.isPending
                }
                onClick={() => void executeFromConfirm()}
              >
                {confirmMutation.isPending || publishMutation.isPending
                  ? 'Confirming…'
                  : confirmState.order
                    ? 'Retry publish'
                    : 'Confirm'}
              </button>

              {executeError ? (
                <div className="t-panel text-red-700">{executeError}</div>
              ) : null}
            </div>
          ) : null}
        </Modal>
      </main>
    )
  }

  if (!runningOrder || !lifecycle) {
    return (
      <main className="mt-4 space-y-6">
        <div className="t-panel text-red-700">
          Investment is missing open order data.
        </div>
      </main>
    )
  }

  const summaryCards = (
    <InvestmentSummaryCards
      investedUsd={data.investedUsd ?? '0'}
      performance={data.performance ?? null}
      openAt={lifecycle.openAt}
      closeAt={lifecycle.closeAt}
      openOrderId={data.investment.openOrderId ?? null}
      closeOrderId={data.investment.closeOrderId ?? null}
    />
  )

  const relativeChange = data.performance?.returnPct ?? null
  const headerOpenPrice = sliced?.bucket[0]?.valueUsd ?? null
  const headerClosePrice = sliced?.bucket.at(-1)?.valueUsd ?? null
  const headerCloseLabel: 'CLOSE' | 'NOW' = lifecycle.closeAt ? 'CLOSE' : 'NOW'

  return (
    <main className="mt-4 space-y-6">
      {investmentQuery.isFetching ? (
        <div className="text-t9 text-muted">Updating…</div>
      ) : null}

      {data.investment.pendingOrderId ? (
        <div className="t-panel text-t10">
          Order in progress:{' '}
          <Link
            to="/orders/$id"
            params={{ id: data.investment.pendingOrderId }}
            className="t-link"
          >
            <Identifier value={data.investment.pendingOrderId} />
          </Link>
        </div>
      ) : null}

      <InvestmentAssetBreakdownTable
        bucketName={data.bucketName}
        relativeChange={relativeChange}
        assetRows={assetRows}
        headerOpenPrice={headerOpenPrice}
        headerClosePrice={headerClosePrice}
        headerCloseLabel={headerCloseLabel}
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

      <InvestmentViewTable
        lifecycle={lifecycle}
        openOrderId={data.investment.openOrderId ?? null}
        closeOrderId={data.investment.closeOrderId ?? null}
      />
    </main>
  )
}
