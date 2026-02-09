import { Link } from '@tanstack/react-router'
import type { Benchmarks, InvestmentRow } from '@/shared/domain/types'

function parseUsdString(raw: string | undefined): number {
  if (!raw) return 0
  const n = Number(raw)
  if (!Number.isFinite(n)) return 0
  return n
}

function formatUsd(amount: number): string {
  if (!Number.isFinite(amount)) return '0.00'
  return amount.toFixed(2)
}

function formatPct(pct: number): string {
  if (!Number.isFinite(pct)) return '0.00'
  return pct.toFixed(2)
}

function formatSignedPct(pct: number): string {
  if (!Number.isFinite(pct)) return '—'
  const sign = pct > 0 ? '+' : ''
  return `${sign}${formatPct(pct)}`
}

function dayKey(d: Date): string {
  return d.toISOString().slice(0, 10)
}

function seriesReturnPctBetween(args: {
  series: Array<{ t: Date; valueUsd: number }>
  startAt: Date
  endAt: Date
}): number | null {
  if (args.series.length === 0) return null

  const sorted = args.series
    .slice()
    .sort((a, b) => a.t.getTime() - b.t.getTime())

  const startKey = dayKey(args.startAt)
  const endKey = dayKey(args.endAt)

  const endPoint = (() => {
    for (let i = sorted.length - 1; i >= 0; i -= 1) {
      if (dayKey(sorted[i].t) <= endKey) return sorted[i]
    }
    return null
  })()

  if (!endPoint) return null

  const startIdx = sorted.findIndex((p) => dayKey(p.t) >= startKey)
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
  intentsAccountId?: string | null
  onExitInvestment?: (investment: InvestmentRow) => void
}) {
  const hasWalletPosition = Boolean(props.intentsAccountId)

  const investmentInputs = props.investments.map((row) => {
    const investedUsd = parseUsdString(row.investedUsd)
    const valueUsd = parseUsdString(row.valueUsd)
    return { row, investedUsd, valueUsd }
  })

  const investedTotal = investmentInputs.reduce(
    (sum, it) => sum + it.investedUsd,
    0,
  )
  const valueTotal = investmentInputs.reduce((sum, it) => sum + it.valueUsd, 0)
  const pnlTotal = valueTotal - investedTotal
  const portfolioReturnPct = investedTotal > 0 ? pnlTotal / investedTotal : 0
  const pnlPctTotal = portfolioReturnPct * 100

  const investedTotalStr = formatUsd(investedTotal)
  const valueTotalStr = formatUsd(valueTotal)
  const pnlTotalStr = formatUsd(pnlTotal)
  const pnlPctTotalStr = formatPct(pnlPctTotal)

  const benchmarkComparisons = [
    { id: 'btc', label: 'BTC', series: props.benchmarks.btc },
    { id: 'sp500', label: 'S&P 500', series: props.benchmarks.sp500 },
    { id: 'gold', label: 'GOLD', series: props.benchmarks.gold },
  ].map((benchmark) => {
    if (investmentInputs.length === 0 || investedTotal <= 0) {
      return {
        ...benchmark,
        relativePctPoints: null,
      }
    }

    let coveredInvested = 0
    let numerator = 0
    for (const it of investmentInputs) {
      if (it.investedUsd <= 0) continue
      const startAt = it.row.performance?.startAt ?? it.row.boughtAt
      const endAt = it.row.performance?.endAt ?? it.row.boughtAt
      const r = seriesReturnPctBetween({
        series: benchmark.series,
        startAt,
        endAt,
      })
      if (r === null) continue
      numerator += it.investedUsd * r
      coveredInvested += it.investedUsd
    }

    const coverage = investedTotal > 0 ? coveredInvested / investedTotal : 0
    if (coveredInvested <= 0 || coverage < 0.99) {
      return {
        ...benchmark,
        relativePctPoints: null,
      }
    }

    const benchmarkReturnPct = numerator / coveredInvested
    const relativePctPoints = (benchmarkReturnPct - portfolioReturnPct) * 100
    return { ...benchmark, relativePctPoints }
  })

  return (
    <div className="space-y-6">
      <section className="t-panel">
        <h1 className="text-t12 font-bold">PORTFOLIO</h1>
        {!hasWalletPosition ? (
          <div className="mt-3 text-t10 text-muted">
            Connect your wallet to view portfolio PnL.
          </div>
        ) : (
          <>
            <div className="mt-4 grid grid-cols-2 gap-3 text-t10 sm:grid-cols-4">
              <div className="border border-ink p-2">
                <div className="text-t9 text-muted">Invested</div>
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
                  className={[
                    'font-bold tabular-nums',
                    pnlTotal > 0
                      ? 'text-green-700'
                      : pnlTotal < 0
                        ? 'text-red-700'
                        : null,
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  ${pnlTotalStr}
                </div>
              </div>
              <div className="border border-ink p-2">
                <div className="text-t9 text-muted">PnL %</div>
                <div className="font-bold tabular-nums">{pnlPctTotalStr}%</div>
              </div>
            </div>

            <div className="mt-4 border-t border-ink/20 pt-4">
              <div className="text-t9 font-bold">BENCHMARKS (VS PORTFOLIO)</div>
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
                          b.relativePctPoints > 0
                            ? 'text-green-700'
                            : b.relativePctPoints < 0
                              ? 'text-red-700'
                              : null,
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      >
                        {formatSignedPct(b.relativePctPoints)}%
                      </div>
                    )}
                    <div className="mt-1 text-t9 text-muted">
                      Relative return (pp)
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </section>

      <section className="t-panel">
        <h2 className="t-panel-title">INVESTMENTS</h2>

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
                  <th className="py-1 pr-4">BASKET</th>
                  <th className="py-1 pr-4">BOUGHT</th>
                  <th className="py-1 pr-4">INVESTED (USD)</th>
                  <th className="py-1 pr-4">VALUE (USD)</th>
                  <th className="py-1 pr-4">PnL (USD)</th>
                  <th className="py-1 pr-4">PnL %</th>
                  <th className="py-1 pr-4">ORDER</th>
                  <th className="py-1 pr-0 text-right">x</th>
                </tr>
              </thead>
              <tbody>
                {props.investments.map((row) => {
                  return (
                    <tr key={row.orderId} className="border-b border-ink/20">
                      <td className="py-1 pr-4 font-bold">{row.basketName}</td>
                      <td className="py-1 pr-4 tabular-nums">
                        {row.boughtAt.toISOString().slice(0, 10)}
                      </td>
                      <td className="py-1 pr-4 tabular-nums">
                        ${row.investedUsd}
                      </td>
                      <td className="py-1 pr-4 tabular-nums">
                        ${row.valueUsd}
                      </td>
                      <td className="py-1 pr-4 tabular-nums">${row.pnlUsd}</td>
                      <td className="py-1 pr-4 tabular-nums">{row.pnlPct}%</td>
                      <td className="py-1 pr-4">
                        <Link
                          to="/portfolio/investments/$id"
                          params={{ id: row.orderId }}
                          className="t-link font-mono tabular-nums"
                        >
                          {row.orderId.slice(0, 8)}…
                        </Link>
                      </td>
                      <td className="py-1 pr-0 text-right">
                        <button
                          type="button"
                          className="t-btn px-2 py-0.5 text-t9 disabled:cursor-not-allowed disabled:opacity-50"
                          aria-label={`Exit ${row.basketName} position`}
                          disabled={!props.onExitInvestment}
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
