import type {
  Benchmarks,
  InvestmentRow,
  PnLSummary,
} from '@/shared/domain/types'
import type { SeriesPerformanceInterval } from '@/shared/pnl/seriesPerformance'
import { parseUsd } from '@/shared/format'
import { summarizeSeriesPerformance } from '@/shared/pnl/seriesPerformance'

type BenchmarkKey = 'btc' | 'sp500' | 'gold'

type BenchmarkInput = {
  id: BenchmarkKey
  label: string
  series: Benchmarks[BenchmarkKey]
}

type InvestmentInput = {
  row: InvestmentRow
  investedUsd: number
  valueUsd: number
}

export type PortfolioBenchmarkComparison = {
  id: BenchmarkKey
  label: string
  relativePctPoints: number | null
  coverage: number
}

function benchmarkInputs(benchmarks: Benchmarks): Array<BenchmarkInput> {
  return [
    { id: 'btc', label: 'BTC', series: benchmarks.btc },
    { id: 'sp500', label: 'S&P 500', series: benchmarks.sp500 },
    { id: 'gold', label: 'GOLD', series: benchmarks.gold },
  ]
}

function toInvestmentInputs(
  investments: Array<InvestmentRow>,
): Array<InvestmentInput> {
  return investments.map((row) => ({
    row,
    investedUsd: parseUsd(row.investedUsd),
    valueUsd: parseUsd(row.valueUsd),
  }))
}

function resolvePortfolioReturnPct(args: {
  investments: Array<InvestmentInput>
  pnlSummary?: PnLSummary | null
}): {
  portfolioReturnPct: number
  investedTotal: number
  snapshotCostBasisUsd: number
} {
  const snapshotCostBasisUsd = args.pnlSummary
    ? parseUsd(args.pnlSummary.costBasisUsd)
    : 0
  const snapshotValueUsd = args.pnlSummary
    ? parseUsd(args.pnlSummary.valueUsd)
    : 0

  const nonDraftInvestmentInputs = args.investments.filter(
    (it) => it.row.status !== 'OPEN',
  )

  const investedTotalFromInvestments = nonDraftInvestmentInputs.reduce(
    (sum, it) => sum + it.investedUsd,
    0,
  )
  const valueTotalFromInvestments = nonDraftInvestmentInputs.reduce(
    (sum, it) => sum + it.valueUsd,
    0,
  )

  const hasSnapshotTotals = snapshotCostBasisUsd > 0 || snapshotValueUsd > 0
  const hasInvestmentTotals =
    investedTotalFromInvestments > 0 || valueTotalFromInvestments > 0
  const useSnapshotTotals = hasSnapshotTotals || !hasInvestmentTotals

  const investedTotal = useSnapshotTotals
    ? snapshotCostBasisUsd
    : investedTotalFromInvestments
  const valueTotal = useSnapshotTotals
    ? snapshotValueUsd
    : valueTotalFromInvestments

  const pnlTotal = valueTotal - investedTotal
  const portfolioReturnPct = investedTotal > 0 ? pnlTotal / investedTotal : 0

  return { portfolioReturnPct, investedTotal, snapshotCostBasisUsd }
}

function clampCoverageThreshold(value: number | undefined): number {
  if (!Number.isFinite(value)) return 0.5
  return Math.max(0, Math.min(1, value ?? 0.5))
}

export function computePortfolioBenchmarkComparisons(args: {
  benchmarks: Benchmarks
  investments: Array<InvestmentRow>
  pnlSummary?: PnLSummary | null
  interval?: SeriesPerformanceInterval
  now?: Date
  coverageThreshold?: number
}): Array<PortfolioBenchmarkComparison> {
  const interval = args.interval ?? 'day'
  const now = args.now ?? new Date()
  const coverageThreshold = clampCoverageThreshold(args.coverageThreshold)

  const investments = toInvestmentInputs(args.investments)
  const benchmarkInvestmentInputs = investments.filter(
    (it) => it.row.status === 'RUNNING' || it.row.status === 'CLOSED',
  )
  const benchmarkInvestedTotal = benchmarkInvestmentInputs.reduce(
    (sum, it) => sum + it.investedUsd,
    0,
  )

  const { portfolioReturnPct, investedTotal, snapshotCostBasisUsd } =
    resolvePortfolioReturnPct({
      investments,
      pnlSummary: args.pnlSummary,
    })

  const benchmarkCoverageDenominator =
    snapshotCostBasisUsd > investedTotal ? snapshotCostBasisUsd : investedTotal

  return benchmarkInputs(args.benchmarks).map((benchmark) => {
    if (benchmarkInvestmentInputs.length === 0 || benchmarkInvestedTotal <= 0) {
      return {
        ...benchmark,
        relativePctPoints: null,
        coverage: 0,
      }
    }

    let coveredInvested = 0
    let numerator = 0

    for (const it of benchmarkInvestmentInputs) {
      if (it.investedUsd <= 0) continue

      const startAt = it.row.openAt ?? it.row.createdAt
      const endAt = it.row.closeAt ?? now
      const performance = summarizeSeriesPerformance({
        series: benchmark.series,
        startAt,
        endAt,
        interval,
      })

      const benchmarkReturnPct = performance?.returnPct
      if (benchmarkReturnPct === undefined) continue

      numerator += it.investedUsd * benchmarkReturnPct
      coveredInvested += it.investedUsd
    }

    const coverage =
      benchmarkCoverageDenominator > 0
        ? coveredInvested / benchmarkCoverageDenominator
        : 0

    if (coveredInvested <= 0 || coverage < coverageThreshold) {
      return {
        ...benchmark,
        relativePctPoints: null,
        coverage,
      }
    }

    const benchmarkReturnPct = numerator / coveredInvested
    const relativePctPoints = (portfolioReturnPct - benchmarkReturnPct) * 100

    return {
      ...benchmark,
      relativePctPoints,
      coverage,
    }
  })
}
