import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'

import { InvestmentAssetBreakdownTable } from './InvestmentAssetBreakdownTable'
import { InvestmentSummaryCards } from './InvestmentSummaryCards'
import {
  buildInvestmentAssetPerformanceRows,
  sliceComparisonToOpenCloseWindow,
} from './investmentPerformance'

import { PerformanceChart } from '@/client/features/baskets'
import { useTRPC } from '@/client/integrations/trpc/react'

export function InvestmentPage({ orderId }: { orderId: string }) {
  const trpc = useTRPC()

  const investmentQuery = useQuery(
    trpc.portfolio.getInvestmentPerformance.queryOptions({ orderId }),
  )

  const data = investmentQuery.data

  const sliced = useMemo(() => {
    if (!data) return null

    return sliceComparisonToOpenCloseWindow({
      comparison: data.comparison,
      performanceStartAt: data.performance?.startAt ?? null,
      orderCreatedAt: data.order.createdAt,
    })
  }, [data?.comparison, data?.order.createdAt, data?.performance?.startAt])

  const assetRows = useMemo(() => {
    if (!data) return []

    return buildInvestmentAssetPerformanceRows({
      legs: data.order.quote.legs,
      componentSeries: sliced?.componentSeries ?? [],
    })
  }, [data?.order.quote.legs, sliced?.componentSeries])

  const summaryCards = data ? (
    <InvestmentSummaryCards
      investedUsd={data.investedUsd}
      performance={data.performance}
      openOrderId={data.openOrderId}
      closeOrderId={data.closeOrderId ?? null}
    />
  ) : null

  if (investmentQuery.isLoading) {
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

  if (!data) {
    return (
      <main className="mt-4 space-y-6">
        <div className="text-t10">Not found</div>
      </main>
    )
  }

  const relativeChange = data.performance?.returnPct ?? null

  return (
    <main className="mt-4 space-y-6">
      <InvestmentAssetBreakdownTable
        basketName={data.basketName}
        relativeChange={relativeChange}
        assetRows={assetRows}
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
          basketLabel={data.basketName}
          basketPoints={sliced.basket}
          benchmarkSeries={sliced.benchmarks}
        />
      )}
    </main>
  )
}
