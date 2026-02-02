import type {
  BasketPnLRow,
  Benchmarks,
  Holding,
  PnLSummary,
} from '@/shared/domain/types'

function last<T>(arr: Array<T>): T | undefined {
  return arr[arr.length - 1]
}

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

export function PnLDashboard(props: {
  holdings: Array<Holding>
  pnl: PnLSummary
  benchmarks: Benchmarks
  basketPnl: Array<BasketPnLRow>
  intentsAccountId?: string | null
}) {
  const lastBtc = last(props.benchmarks.btc)
  const lastSp = last(props.benchmarks.sp500)
  const lastGold = last(props.benchmarks.gold)

  const hasWalletPosition = Boolean(props.intentsAccountId)
  const investedTotal = props.basketPnl.reduce(
    (sum, row) => sum + parseUsdString(row.investedUsd),
    0,
  )
  const valueTotal = props.basketPnl.reduce(
    (sum, row) => sum + parseUsdString(row.valueUsd),
    0,
  )
  const pnlTotal = valueTotal - investedTotal
  const pnlPctTotal = investedTotal > 0 ? (pnlTotal / investedTotal) * 100 : 0

  const investedTotalStr = formatUsd(investedTotal)
  const valueTotalStr = formatUsd(valueTotal)
  const pnlTotalStr = formatUsd(pnlTotal)
  const pnlPctTotalStr = formatPct(pnlPctTotal)

  return (
    <div className="space-y-6">
      <section className="t-panel">
        <h1 className="text-t12 font-bold">PORTFOLIO</h1>
        {!hasWalletPosition ? (
          <div className="mt-3 text-t10 text-muted">
            Connect your wallet to view portfolio PnL.
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-3 text-t10 sm:grid-cols-4">
            <div className="border border-ink p-2">
              <div className="text-t9 text-muted">Invested</div>
              <div className="font-bold tabular-nums">${investedTotalStr}</div>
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
        )}
      </section>

      <section className="t-panel">
        <h2 className="t-panel-title">BASKETS</h2>

        {!props.intentsAccountId ? (
          <div className="mt-3 text-t10 text-muted">
            Connect your wallet to view basket PnL.
          </div>
        ) : props.basketPnl.length === 0 ? (
          <div className="mt-3 text-t10 text-muted">
            No basket purchases yet.
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left text-t10">
              <thead>
                <tr className="border-b border-ink">
                  <th className="py-1 pr-4">BASKET</th>
                  <th className="py-1 pr-4">INVESTED (USD)</th>
                  <th className="py-1 pr-4">VALUE (USD)</th>
                  <th className="py-1 pr-4">PnL (USD)</th>
                  <th className="py-1 pr-4">PnL %</th>
                  <th className="py-1 pr-0">BALANCE</th>
                </tr>
              </thead>
              <tbody>
                {props.basketPnl.map((row) => {
                  const mismatchHint =
                    row.balanceChangedTokenIds.length > 0
                      ? row.balanceChangedTokenIds.join(', ')
                      : undefined

                  return (
                    <tr key={row.basketId} className="border-b border-ink/20">
                      <td className="py-1 pr-4 font-bold">{row.basketName}</td>
                      <td className="py-1 pr-4 tabular-nums">
                        ${row.investedUsd}
                      </td>
                      <td className="py-1 pr-4 tabular-nums">
                        ${row.valueUsd}
                      </td>
                      <td className="py-1 pr-4 tabular-nums">${row.pnlUsd}</td>
                      <td className="py-1 pr-4 tabular-nums">{row.pnlPct}%</td>
                      <td className="py-1 pr-0">
                        {row.balanceChanged ? (
                          <span
                            className="t-badge text-red-700"
                            title={
                              mismatchHint
                                ? `Mismatched token IDs: ${mismatchHint}`
                                : undefined
                            }
                          >
                            CHANGED
                          </span>
                        ) : (
                          <span className="t-badge text-muted">OK</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="t-panel">
        <h2 className="t-panel-title">BENCHMARKS (LATEST)</h2>
        <div className="mt-3 grid grid-cols-1 gap-3 text-t10 sm:grid-cols-3">
          <div className="border border-ink p-2">
            <div className="text-t9 text-muted">BTC</div>
            <div className="font-bold tabular-nums">
              {lastBtc ? `$${lastBtc.valueUsd.toFixed(2)}` : '—'}
            </div>
          </div>
          <div className="border border-ink p-2">
            <div className="text-t9 text-muted">S&amp;P 500 (proxy)</div>
            <div className="font-bold tabular-nums">
              {lastSp ? `$${lastSp.valueUsd.toFixed(2)}` : '—'}
            </div>
          </div>
          <div className="border border-ink p-2">
            <div className="text-t9 text-muted">Gold (XAU/USD)</div>
            <div className="font-bold tabular-nums">
              {lastGold ? `$${lastGold.valueUsd.toFixed(2)}` : '—'}
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
