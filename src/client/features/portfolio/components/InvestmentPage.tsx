import { useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'

import { useInvestmentCloseFlow } from '../hooks/useInvestmentCloseFlow'
import { useInvestmentPageData } from '../hooks/useInvestmentPageData'
import { useInvestmentRebalanceFlow } from '../hooks/useInvestmentRebalanceFlow'
import { CloseInvestmentDialog } from './CloseInvestmentDialog'
import { InvestmentActiveOrderBanner } from './InvestmentActiveOrderBanner'
import { InvestmentClosedDraftSection } from './InvestmentClosedDraftSection'
import { InvestmentMissingOrderSection } from './InvestmentMissingOrderSection'
import { InvestmentOpenSection } from './InvestmentOpenSection'
import { InvestmentPageActions } from './InvestmentPageActions'
import { InvestmentPerformanceSection } from './InvestmentPerformanceSection'
import { RebalanceInvestmentDialog } from './RebalanceInvestmentDialog'

import type { InvestmentRow } from '@/shared/domain/types'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useAccount } from '@/client/integrations/wallet'
import { AppErrorPanel } from '@/client/ui/components/AppErrorPanel'

export function InvestmentPage({ investmentId }: { investmentId: string }) {
  const trpc = useTRPC()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const account = useAccount()
  const pageData = useInvestmentPageData({ investmentId })

  const investmentQuery = pageData.investmentQuery
  const [isExitDialogOpen, setIsExitDialogOpen] = useState(false)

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

  const runningOrder = pageData.runningOrder
  const lifecycle = pageData.lifecycle
  const investmentActionBlockedReason = !account.canMutate
    ? 'Read-only view mode is active. Close view mode to manage investments.'
    : null
  const pageActions = (
    <InvestmentPageActions
      bucketId={data.bucketId}
      bucketName={data.bucketName}
      canCopyBucket={pageData.canCopyBucket}
      canRebalanceInvestment={pageData.canRebalanceInvestment}
      canCloseInvestment={pageData.canCloseInvestment}
      investmentActionBlockedReason={investmentActionBlockedReason}
      isRebalanceSubmitting={rebalanceFlow.dialogProps.isSubmitting}
      isCloseSubmitting={closeFlow.dialogProps.isSubmitting}
      onOpenRebalance={rebalanceFlow.openDialog}
      onOpenClose={() => setIsExitDialogOpen(true)}
    />
  )
  const activeOrderBanner = (
    <InvestmentActiveOrderBanner
      activeOrderId={pageData.activeOrderId}
      showActiveOrderBanner={pageData.shouldShowActiveOrderBanner}
      showVerificationError={pageData.shouldShowActiveOrderVerificationError}
    />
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
        {pageActions}
        {activeOrderBanner}
        <InvestmentOpenSection
          investmentId={data.investment.id}
          bucket={data.bucket}
          defaultFundingTokenId={data.pageConfig.defaultFundingTokenId}
          defaultSpendAmount={data.pageConfig.defaultSpendAmount}
          defaultSlippageBps={data.pageConfig.defaultSlippageBps}
          isRefreshing={investmentQuery.isFetching}
        />

        {rebalanceDialog}
        {exitDialog}
      </main>
    )
  }

  if (data.investment.status === 'CLOSED' && !runningOrder) {
    return (
      <main className="t-page space-y-6">
        {pageActions}
        <InvestmentClosedDraftSection
          bucket={data.bucket}
          isRefreshing={investmentQuery.isFetching}
        />

        {rebalanceDialog}
        {exitDialog}
      </main>
    )
  }

  if (!runningOrder || !lifecycle) {
    return (
      <main className="t-page space-y-6">
        {pageActions}
        <InvestmentMissingOrderSection />

        {rebalanceDialog}
        {exitDialog}
      </main>
    )
  }

  return (
    <main className="t-page space-y-6">
      {pageActions}
      {activeOrderBanner}

      <InvestmentPerformanceSection
        bucketName={data.bucketName}
        investedUsd={data.investedUsd}
        pnlUsd={data.pnlUsd}
        pnlPct={data.pnlPct}
        openAt={lifecycle.openAt}
        closeAt={lifecycle.closeAt}
        openOrderId={data.investment.openOrderId ?? null}
        closeOrderId={data.investment.closeOrderId ?? null}
        comparisonInterval={data.comparison?.interval}
        sliced={pageData.sliced}
        relativeChange={pageData.relativeChange}
        assetRows={pageData.assetRows}
        headerCloseLabel={pageData.headerCloseLabel}
        isRefreshing={investmentQuery.isFetching}
      />

      {rebalanceDialog}
      {exitDialog}
    </main>
  )
}
