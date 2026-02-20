import { Link } from '@tanstack/react-router'
import type {
  Benchmarks,
  Holding,
  InvestmentRow,
  PnLSummary,
} from '@/shared/domain/types'
import { Identifier } from '@/client/ui/components/Identifier'
import {
  formatSignedPnlPctFromPercent,
  formatSignedPnlUsd,
  pnlToneClass,
} from '@/client/ui/lib/pnlDisplay'
import { formatUsd, formatUtcYMD, parseUsd } from '@/shared/format'

function seriesReturnPctBetween(args: {
  series: Array<{ t: Date; valueUsd: number }>
  startAt: Date
  endAt: Date
}): number | null {
  if (args.series.length === 0) return null

  const sorted = args.series
    .slice()
    .sort((a, b) => a.t.getTime() - b.t.getTime())

  const startKey = formatUtcYMD(args.startAt)
  const endKey = formatUtcYMD(args.endAt)

  const endPoint = (() => {
    for (let i = sorted.length - 1; i >= 0; i -= 1) {
      if (formatUtcYMD(sorted[i].t) <= endKey) return sorted[i]
    }
    return null
  })()

  if (!endPoint) return null

  const startIdx = sorted.findIndex((p) => formatUtcYMD(p.t) >= startKey)
  const startPoint =
    startIdx === -1 ? sorted[sorted.length - 1] : sorted[startIdx]

  if (startPoint.t.getTime() > endPoint.t.getTime()) return 0
  if (!Number.isFinite(startPoint.valueUsd) || startPoint.valueUsd <= 0)
    return null
  if (!Number.isFinite(endPoint.valueUsd)) return null

  return (endPoint.valueUsd - startPoint.valueUsd) / startPoint.valueUsd
}

export function PnLDashboard(props: {
  benchmarks: Benchmarks
  investments: Array<InvestmentRow>
  holdings?: Array<Holding>
  pnlSummary?: PnLSummary | null
  intentsAccountId?: string | null
  onExitInvestment?: (investment: InvestmentRow) => void
  onExportHistoryCsv?: () => void
  isExporting?: boolean
}) {
  const hasWalletPosition = Boolean(props.intentsAccountId)

  const snapshotCostBasisUsd = props.pnlSummary
    ? parseUsd(props.pnlSummary.costBasisUsd)
    : 0
  const snapshotValueUsd = props.pnlSummary
    ? parseUsd(props.pnlSummary.valueUsd)
    : 0

  const investmentInputs = props.investments.map((row) => {
    const investedUsd = parseUsd(row.investedUsd)
    const valueUsd = parseUsd(row.valueUsd)
    return { row, investedUsd, valueUsd }
  })
  const nonDraftInvestmentInputs = investmentInputs.filter(
    (it) => it.row.status !== 'OPEN',
  )
  const benchmarkInvestmentInputs = investmentInputs.filter(
    (it) => it.row.status === 'RUNNING' || it.row.status === 'CLOSED',
  )
  const benchmarkInvestedTotal = benchmarkInvestmentInputs.reduce(
    (sum, it) => sum + it.investedUsd,
    0,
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
  const pnlPctTotal = portfolioReturnPct * 100
  const benchmarkCoverageDenominator =
    snapshotCostBasisUsd > investedTotal ? snapshotCostBasisUsd : investedTotal

  const investedTotalStr = formatUsd(investedTotal)
  const valueTotalStr = formatUsd(valueTotal)
  const pnlTotalStr = formatSignedPnlUsd(pnlTotal)
  const pnlPctTotalStr = formatSignedPnlPctFromPercent(pnlPctTotal)

  const benchmarkComparisons = [
    { id: 'btc', label: 'BTC', series: props.benchmarks.btc },
    { id: 'sp500', label: 'S&P 500', series: props.benchmarks.sp500 },
    { id: 'gold', label: 'GOLD', series: props.benchmarks.gold },
  ].map((benchmark) => {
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
      const endAt = it.row.closeAt ?? it.row.createdAt
      const r = seriesReturnPctBetween({
        series: benchmark.series,
        startAt,
        endAt,
      })
      if (r === null) continue
      numerator += it.investedUsd * r
      coveredInvested += it.investedUsd
    }

    const coverage =
      benchmarkCoverageDenominator > 0
        ? coveredInvested / benchmarkCoverageDenominator
        : 0
    // It's common for older investments to be out of range for the benchmark
    // series (or for some investments to have missing performance). Prefer a
    // "best effort" comparison when we cover most of the portfolio, instead of
    // showing a blank/— section.
    if (coveredInvested <= 0 || coverage < 0.5) {
      return {
        ...benchmark,
        relativePctPoints: null,
        coverage,
      }
    }

    const benchmarkReturnPct = numerator / coveredInvested
    // Express as "portfolio vs benchmark" so positive means the portfolio
    // outperformed over the covered investment windows.
    const relativePctPoints = (portfolioReturnPct - benchmarkReturnPct) * 100
    return { ...benchmark, relativePctPoints, coverage }
  })

  return (
    <div className="space-y-6">
      <section className="t-panel">
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-t12 font-bold">PORTFOLIO</h1>
        </div>
        {!hasWalletPosition ? (
          <div className="mt-3 text-t10 text-muted">
            Connect your wallet to view portfolio PnL.
          </div>
        ) : (
          <>
            <div className="mt-4 grid grid-cols-2 gap-3 text-t10 sm:grid-cols-4">
              <div className="border border-ink p-2">
                <div className="text-t9 text-muted">Cost basis</div>
                <div className="font-bold tabular-nums">
                  ${investedTotalStr}
                </div>
              </div>
              <div className="border border-ink p-2">
                <div className="text-t9 text-muted">Value</div>
                <div className="font-bold tabular-nums">${valueTotalStr}</div>
              </div>
              <div className="border border-ink p-2">
                <div className="text-t9 text-muted">PnL</div>
                <div
                  className={['font-bold tabular-nums', pnlToneClass(pnlTotal)]
                    .filter(Boolean)
                    .join(' ')}
                >
                  {pnlTotalStr}
                </div>
              </div>
              <div className="border border-ink p-2">
                <div className="text-t9 text-muted">PnL %</div>
                <div
                  className={[
                    'font-bold tabular-nums',
                    pnlToneClass(pnlPctTotal),
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  {pnlPctTotalStr}
                </div>
              </div>
            </div>

            {props.holdings && props.holdings.length > 0 ? (
              <div className="mt-4 border-t border-ink/20 pt-4">
                <div className="text-t9 font-bold">HOLDINGS</div>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full border-collapse text-left text-t10">
                    <thead>
                      <tr className="border-b border-ink">
                        <th className="py-1 pr-4">ASSET</th>
                        <th className="py-1 pr-4">AMOUNT</th>
                        <th className="py-1 pr-4">AVG COST (USD)</th>
                        <th className="py-1 pr-0 text-right">VALUE (USD)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {props.holdings.map((h) => (
                        <tr key={h.assetId} className="border-b border-ink/20">
                          <td className="py-1 pr-4 font-bold">{h.symbol}</td>
                          <td className="py-1 pr-4 tabular-nums">{h.amount}</td>
                          <td className="py-1 pr-4 tabular-nums">
                            ${h.avgCostUsd}
                          </td>
                          <td className="py-1 pr-0 text-right tabular-nums">
                            ${h.valueUsd}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            <div className="mt-4 border-t border-ink/20 pt-4">
              <div className="text-t9 font-bold">VS BENCHMARKS</div>
              <div className="mt-3 grid grid-cols-1 gap-3 text-t10 sm:grid-cols-3">
                {benchmarkComparisons.map((b) => (
                  <div key={b.id} className="border border-ink p-2">
                    <div className="text-t9 text-muted">{b.label}</div>
                    {b.relativePctPoints === null ? (
                      <div className="font-bold tabular-nums">—</div>
                    ) : (
                      <div
                        className={[
                          'font-bold tabular-nums',
                          pnlToneClass(b.relativePctPoints),
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      >
                        {formatSignedPnlPctFromPercent(b.relativePctPoints)}
                      </div>
                    )}
                    <div className="mt-1 text-t9 text-muted">
                      Relative return (pp)
                      {b.coverage > 0 && b.coverage < 0.99
                        ? ` \u00b7 Coverage: ${Math.round(b.coverage * 100)}%`
                        : ''}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </section>

      <section className="t-panel">
        <div className="flex items-start justify-between gap-3">
          <h2 className="t-panel-title">INVESTMENTS</h2>
          {hasWalletPosition && props.onExportHistoryCsv ? (
            <button
              type="button"
              className="t-btn"
              disabled={props.isExporting}
              onClick={() => props.onExportHistoryCsv?.()}
            >
              {props.isExporting ? 'EXPORTING…' : 'EXPORT CSV'}
            </button>
          ) : null}
        </div>

        {!props.intentsAccountId ? (
          <div className="mt-3 text-t10 text-muted">
            Connect your wallet to view investments.
          </div>
        ) : props.investments.length === 0 ? (
          <div className="mt-3 text-t10 text-muted">No investments yet.</div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left text-t10">
              <thead>
                <tr className="border-b border-ink">
                  <th className="py-1 pr-4">BUCKET</th>
                  <th className="py-1 pr-4">CREATED</th>
                  <th className="py-1 pr-4">STATUS</th>
                  <th className="py-1 pr-4">INVESTED (USD)</th>
                  <th className="py-1 pr-4">VALUE (USD)</th>
                  <th className="py-1 pr-4">PnL (USD)</th>
                  <th className="py-1 pr-4">PnL %</th>
                  <th className="py-1 pr-4">INVESTMENT</th>
                  <th className="py-1 pr-0 text-right">x</th>
                </tr>
              </thead>
              <tbody>
                {props.investments.map((row) => {
                  return (
                    <tr
                      key={row.investmentId}
                      className="border-b border-ink/20"
                    >
                      <td className="py-1 pr-4 font-bold">{row.bucketName}</td>
                      <td className="py-1 pr-4 tabular-nums">
                        {formatUtcYMD(row.createdAt)}
                      </td>
                      <td className="py-1 pr-4 text-t9 tabular-nums">
                        {row.status}
                      </td>
                      <td className="py-1 pr-4 tabular-nums">
                        ${row.investedUsd}
                      </td>
                      <td className="py-1 pr-4 tabular-nums">
                        ${row.valueUsd}
                      </td>
                      <td
                        className={`py-1 pr-4 tabular-nums ${pnlToneClass(row.pnlUsd)}`}
                      >
                        {formatSignedPnlUsd(row.pnlUsd)}
                      </td>
                      <td
                        className={`py-1 pr-4 tabular-nums ${pnlToneClass(row.pnlPct)}`}
                      >
                        {formatSignedPnlPctFromPercent(row.pnlPct)}
                      </td>
                      <td className="py-1 pr-4">
                        <Link
                          to="/portfolio/investments/$id"
                          params={{ id: row.investmentId }}
                          className="t-link font-mono tabular-nums"
                        >
                          <Identifier value={row.investmentId} />
                        </Link>
                      </td>
                      <td className="py-1 pr-0 text-right">
                        <button
                          type="button"
                          className="t-btn px-2 py-0.5 text-t9 disabled:cursor-not-allowed disabled:opacity-50"
                          aria-label={`Exit ${row.bucketName} position`}
                          disabled={
                            !props.onExitInvestment ||
                            (row.status !== 'RUNNING' && row.status !== 'OPEN')
                          }
                          onClick={() => props.onExitInvestment?.(row)}
                        >
                          x
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
