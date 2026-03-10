import { useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'

import { useInvestmentCloseFlow } from '../hooks/useInvestmentCloseFlow'
import { useInvestmentInvestFlow } from '../hooks/useInvestmentInvestFlow'
import { useInvestmentPageData } from '../hooks/useInvestmentPageData'
import { useInvestmentRebalanceFlow } from '../hooks/useInvestmentRebalanceFlow'
import { CloseInvestmentDialog } from './CloseInvestmentDialog'
import { InvestConfirmDialog } from './InvestConfirmDialog'
import { InvestmentAssetBreakdownTable } from './InvestmentAssetBreakdownTable'
import { InvestmentSummaryCards } from './InvestmentSummaryCards'
import { RebalanceInvestmentDialog } from './RebalanceInvestmentDialog'

import type { InvestmentRow } from '@/shared/domain/types'
import { BucketDetail, PerformanceChart } from '@/client/features/buckets'
import { DepositWidget } from '@/client/features/deposit'
import { BucketOrderPanel } from '@/client/features/orders'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useAccount } from '@/client/integrations/wallet'
import { AppErrorPanel } from '@/client/ui/components/AppErrorPanel'
import { Identifier } from '@/client/ui/components/Identifier'
import { InlineLoadingIndicator } from '@/client/ui/components/InlineLoadingIndicator'

export function InvestmentPage({ investmentId }: { investmentId: string }) {
  const trpc = useTRPC()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const account = useAccount()
  const pageData = useInvestmentPageData({ investmentId })

  const investmentQuery = pageData.investmentQuery
  const [depositPrefill, setDepositPrefill] = useState<{
    originAssetId?: string
    amount?: string
  } | null>(null)
  const [postDepositRefreshNonce, setPostDepositRefreshNonce] = useState(0)
  const [isExitDialogOpen, setIsExitDialogOpen] = useState(false)
  const investFlow = useInvestmentInvestFlow({ investmentId })

  const exitInvestment = useMemo<InvestmentRow | null>(() => {
    const data = pageData.data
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
  }, [isExitDialogOpen, pageData.data])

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
  const rebalanceFlow = useInvestmentRebalanceFlow({
    investmentId,
    investmentQuery,
    isInvestmentOwner: pageData.isInvestmentOwner,
  })
  useEffect(() => {
    if (pageData.isInvestmentOwner) return
    if (!isExitDialogOpen) return
    setIsExitDialogOpen(false)
  }, [isExitDialogOpen, pageData.isInvestmentOwner])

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

  const data = pageData.data
  if (!data) {
    return (
      <main className="t-page space-y-6">
        <div className="text-t10">Not found</div>
      </main>
    )
  }

  const activeOrderBanner = pageData.shouldShowActiveOrderBanner ? (
    <div className="t-panel text-t10">
      Order in progress:{' '}
      <Link
        to="/orders/$id"
        params={{ id: pageData.activeOrderId! }}
        className="t-link"
      >
        <Identifier value={pageData.activeOrderId} />
      </Link>
    </div>
  ) : pageData.shouldShowActiveOrderVerificationError ? (
    <div className="t-panel text-t10 text-muted">
      Unable to load the latest stored order status.
    </div>
  ) : null

  const runningOrder = pageData.runningOrder
  const lifecycle = pageData.lifecycle
  const investmentActionBlockedReason = !account.canMutate
    ? 'Read-only view mode is active. Close view mode to manage investments.'
    : null

  const exitAction = (
    <div className="flex justify-end">
      {pageData.canCopyBucket ? (
        <div className="flex flex-col items-end gap-2">
          <span className="inline-flex items-center gap-1">
            <Link
              to="/buckets/$id"
              params={{ id: data.bucketId }}
              className="t-btn t-btn-primary px-2 py-0.5 text-t9"
            >
              COPY
            </Link>
            {pageData.canRebalanceInvestment ? (
              <button
                type="button"
                className="t-btn px-3 py-1 text-t10 disabled:cursor-not-allowed disabled:opacity-50"
                aria-label={`Rebalance ${data.bucketName} position`}
                disabled={
                  rebalanceFlow.dialogProps.isSubmitting ||
                  Boolean(investmentActionBlockedReason)
                }
                onClick={rebalanceFlow.openDialog}
              >
                REBALANCE
              </button>
            ) : null}
            {pageData.canCloseInvestment ? (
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

  const exitDialog = pageData.canCloseInvestment ? (
    <CloseInvestmentDialog {...closeFlow.dialogProps} />
  ) : null
  const rebalanceDialog = pageData.canRebalanceInvestment ? (
    <RebalanceInvestmentDialog {...rebalanceFlow.dialogProps} />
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
          onOpenConfirm={investFlow.onOpenConfirm}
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

        <InvestConfirmDialog
          {...investFlow.dialogProps}
          linkedInvestmentId={investmentId}
        />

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

  return (
    <main className="t-page space-y-6">
      {exitAction}
      {activeOrderBanner}

      <InvestmentAssetBreakdownTable
        bucketName={data.bucketName}
        relativeChange={pageData.relativeChange}
        assetRows={pageData.assetRows}
        headerCloseLabel={pageData.headerCloseLabel}
        headerRight={
          <InlineLoadingIndicator isLoading={investmentQuery.isFetching} />
        }
      />

      {!data.comparison || !pageData.sliced ? (
        <div className="t-panel">
          {summaryCards}
          <div className="mt-3 text-t10 text-muted">No performance data</div>
        </div>
      ) : (
        <PerformanceChart
          title="PERFORMANCE (OPEN = 1.00)"
          topContent={summaryCards}
          range={pageData.sliced.range}
          interval={data.comparison.interval}
          onRangeChange={() => undefined}
          showRangeControls={false}
          bucketLabel={data.bucketName}
          bucketPoints={pageData.sliced.bucket}
          benchmarkSeries={pageData.sliced.benchmarks}
        />
      )}

      {rebalanceDialog}
      {exitDialog}
    </main>
  )
}
