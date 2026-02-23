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
import { computePortfolioBenchmarkComparisons } from '@/shared/pnl/portfolioBenchmarkComparisons'

export function PnLDashboard(props: {
  benchmarks: Benchmarks
  benchmarkInterval?: 'day' | 'hour'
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

  const investedTotalStr = formatUsd(investedTotal)
  const valueTotalStr = formatUsd(valueTotal)
  const pnlTotalStr = formatSignedPnlUsd(pnlTotal)
  const pnlPctTotalStr = formatSignedPnlPctFromPercent(pnlPctTotal)

  const benchmarkComparisons = computePortfolioBenchmarkComparisons({
    benchmarks: props.benchmarks,
    investments: props.investments,
    pnlSummary: props.pnlSummary,
    interval: props.benchmarkInterval ?? 'day',
  })

  return (
    <div className="space-y-6">
      <section className="t-panel">
        <div className="flex items-start justify-between gap-3">
          <h1 className="t-page-title">PORTFOLIO</h1>
        </div>
        {!hasWalletPosition ? (
          <div className="mt-3 text-t10 text-muted">
            Connect your wallet to view portfolio PnL.
          </div>
        ) : (
          <>
            <div className="mt-4 grid grid-cols-2 gap-3 text-t10 sm:grid-cols-4">
              <div className="rounded-sm border border-[#c6d6e8] bg-[#edf5fa] p-2">
                <div className="text-t9 text-muted">Cost basis</div>
                <div className="font-bold tabular-nums">
                  ${investedTotalStr}
                </div>
              </div>
              <div className="rounded-sm border border-[#c6d6e8] bg-[#edf5fa] p-2">
                <div className="text-t9 text-muted">Value</div>
                <div className="font-bold tabular-nums">${valueTotalStr}</div>
              </div>
              <div className="rounded-sm border border-[#c6d6e8] bg-[#edf5fa] p-2">
                <div className="text-t9 text-muted">PnL</div>
                <div
                  className={['font-bold tabular-nums', pnlToneClass(pnlTotal)]
                    .filter(Boolean)
                    .join(' ')}
                >
                  {pnlTotalStr}
                </div>
              </div>
              <div className="rounded-sm border border-[#c6d6e8] bg-[#edf5fa] p-2">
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
              <div className="mt-4 border-t border-[#d7e3ef] pt-4">
                <div className="font-slab text-t12 font-medium">Holdings</div>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full border-collapse text-left text-t10">
                    <thead>
                      <tr className="border-b border-[#c6d6e8] bg-[#edf5fa]">
                        <th className="py-1 pr-4">ASSET</th>
                        <th className="py-1 pr-4">AMOUNT</th>
                        <th className="py-1 pr-4">AVG COST (USD)</th>
                        <th className="py-1 pr-0 text-right">VALUE (USD)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {props.holdings.map((h) => (
                        <tr
                          key={h.assetId}
                          className="border-b border-[#e1e9f2]"
                        >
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

            <div className="mt-4 border-t border-[#d7e3ef] pt-4">
              <div className="font-slab text-t12 font-medium">
                VS BENCHMARKS
              </div>
              <div className="mt-3 grid grid-cols-1 gap-3 text-t10 sm:grid-cols-3">
                {benchmarkComparisons.map((b) => (
                  <div
                    key={b.id}
                    className="rounded-sm border border-[#c6d6e8] bg-[#edf5fa] p-2"
                  >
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
                <tr className="border-b border-[#c6d6e8] bg-[#edf5fa]">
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
                      className="border-b border-[#e1e9f2]"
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
