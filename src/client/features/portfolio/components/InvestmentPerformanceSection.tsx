import { InvestmentAssetBreakdownTable } from './InvestmentAssetBreakdownTable'
import { InvestmentSummaryCards } from './InvestmentSummaryCards'
import type { BucketComparisonInterval } from '@/shared/domain/types'
import type {
  InvestmentAssetPerformanceRow,
  SlicedInvestmentComparison,
} from '@/client/features/portfolio/lib/investmentPerformance'
import { PerformanceChart } from '@/client/features/buckets'
import { InlineLoadingIndicator } from '@/client/ui/components/InlineLoadingIndicator'

type InvestmentPerformanceSectionProps = {
  bucketName: string
  investedUsd: string
  pnlUsd: string
  pnlPct: string
  openAt: Date
  closeAt: Date | null
  openOrderId: string | null
  closeOrderId: string | null
  comparisonInterval?: BucketComparisonInterval
  sliced: SlicedInvestmentComparison | null
  assetRows: Array<InvestmentAssetPerformanceRow>
  relativeChange: number
  headerCloseLabel: 'CLOSE' | 'NOW'
  isRefreshing: boolean
}

export function InvestmentPerformanceSection(
  props: InvestmentPerformanceSectionProps,
) {
  const summaryCards = (
    <InvestmentSummaryCards
      investedUsd={props.investedUsd}
      pnlUsd={props.pnlUsd}
      pnlPct={props.pnlPct}
      openAt={props.openAt}
      closeAt={props.closeAt}
      openOrderId={props.openOrderId}
      closeOrderId={props.closeOrderId}
    />
  )

  return (
    <>
      <InvestmentAssetBreakdownTable
        bucketName={props.bucketName}
        relativeChange={props.relativeChange}
        assetRows={props.assetRows}
        headerCloseLabel={props.headerCloseLabel}
        headerRight={<InlineLoadingIndicator isLoading={props.isRefreshing} />}
      />

      {!props.comparisonInterval || !props.sliced ? (
        <div className="t-panel">
          {summaryCards}
          <div className="mt-3 text-t10 text-muted">No performance data</div>
        </div>
      ) : (
        <PerformanceChart
          title="PERFORMANCE (OPEN = 1.00)"
          topContent={summaryCards}
          range={props.sliced.range}
          interval={props.comparisonInterval}
          onRangeChange={() => undefined}
          showRangeControls={false}
          bucketLabel={props.bucketName}
          bucketPoints={props.sliced.bucket}
          benchmarkSeries={props.sliced.benchmarks}
        />
      )}
    </>
  )
}
