import type {
  Benchmarks,
  Holding,
  InvestmentRow,
  PnLSummary,
} from '@/shared/domain/types'
import {
  formatSignedPnlPctFromPercent,
  formatSignedPnlUsd,
  pnlToneClass,
} from '@/client/ui/lib/pnlDisplay'
import { formatUsd, parseUsd } from '@/shared/format'
import { computePortfolioBenchmarkComparisons } from '@/shared/pnl/portfolioBenchmarkComparisons'

type PortfolioSectionProps = {
  benchmarks: Benchmarks
  benchmarkInterval?: 'day' | 'hour'
  investments: Array<InvestmentRow>
  holdings?: Array<Holding>
  pnlSummary?: PnLSummary | null
  asOf?: Date | string | null
  intentsAccountId?: string | null
}

export function PortfolioSection(props: PortfolioSectionProps) {
  const asOfLabel = (() => {
    if (!props.asOf) return null
    const parsed =
      props.asOf instanceof Date ? props.asOf : new Date(props.asOf)
    if (!Number.isFinite(parsed.getTime())) return null
    return parsed.toLocaleTimeString(undefined, {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
  })()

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
    <section className="t-panel">
      <div className="flex items-start justify-between gap-3">
        <h1 className="t-page-title">PORTFOLIO</h1>
      </div>
      {asOfLabel ? (
        <div className="mt-1 text-t9 text-muted">{`Prices as of ${asOfLabel}`}</div>
      ) : null}

      {!hasWalletPosition ? (
        <div className="mt-3 text-t10 text-muted">
          Connect your wallet to view portfolio PnL.
        </div>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3 text-t10 sm:grid-cols-4">
            <div className="border border-ink bg-paper p-2">
              <div className="text-t9 text-muted">Cost basis</div>
              <div className="font-bold tabular-nums">${investedTotalStr}</div>
            </div>
            <div className="border border-ink bg-paper p-2">
              <div className="text-t9 text-muted">Value</div>
              <div className="font-bold tabular-nums">${valueTotalStr}</div>
            </div>
            <div className="border border-ink bg-paper p-2">
              <div className="text-t9 text-muted">PnL</div>
              <div
                className={['font-bold tabular-nums', pnlToneClass(pnlTotal)]
                  .filter(Boolean)
                  .join(' ')}
              >
                {pnlTotalStr}
              </div>
            </div>
            <div className="border border-ink bg-paper p-2">
              <div className="text-t9 text-muted">PnL %</div>
              <div
                className={['font-bold tabular-nums', pnlToneClass(pnlPctTotal)]
                  .filter(Boolean)
                  .join(' ')}
              >
                {pnlPctTotalStr}
              </div>
            </div>
          </div>

          {props.holdings && props.holdings.length > 0 ? (
            <div className="mt-4 border-t border-ink pt-4">
              <div className="text-t9 font-bold uppercase tracking-wide text-muted">
                Holdings
              </div>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full border-collapse text-left text-t10">
                  <thead>
                    <tr className="border-b border-ink bg-paper">
                      <th className="py-1 pr-4">ASSET</th>
                      <th className="py-1 pr-4">AMOUNT</th>
                      <th className="py-1 pr-4">AVG COST (USD)</th>
                      <th className="py-1 pr-0 text-right">VALUE (USD)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {props.holdings.map((holding) => (
                      <tr
                        key={holding.assetId}
                        className="border-b border-ink/20"
                      >
                        <td className="py-1 pr-4 font-bold">
                          {holding.symbol}
                        </td>
                        <td className="py-1 pr-4 tabular-nums">
                          {holding.amount}
                        </td>
                        <td className="py-1 pr-4 tabular-nums">
                          ${holding.avgCostUsd}
                        </td>
                        <td className="py-1 pr-0 text-right tabular-nums">
                          ${holding.valueUsd}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          <div className="mt-4 border-t border-ink pt-4">
            <div className="text-t9 font-bold uppercase tracking-wide text-muted">
              VS BENCHMARKS
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 text-t10 sm:grid-cols-3">
              {benchmarkComparisons.map((comparison) => (
                <div
                  key={comparison.id}
                  className="border border-ink bg-paper p-2"
                >
                  <div className="text-t9 text-muted">{comparison.label}</div>
                  {comparison.relativePctPoints === null ? (
                    <div className="font-bold tabular-nums">—</div>
                  ) : (
                    <div
                      className={[
                        'font-bold tabular-nums',
                        pnlToneClass(comparison.relativePctPoints),
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    >
                      {formatSignedPnlPctFromPercent(
                        comparison.relativePctPoints,
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  )
}
