import type { Benchmarks, Holding, PnLSummary } from '@/shared/domain/types'

function last<T>(arr: Array<T>): T | undefined {
  return arr[arr.length - 1]
}

export function PnLDashboard(props: {
  holdings: Array<Holding>
  pnl: PnLSummary
  benchmarks: Benchmarks
}) {
  const lastBtc = last(props.benchmarks.btc)
  const lastSp = last(props.benchmarks.sp500)
  const lastGold = last(props.benchmarks.gold)

  return (
    <div className="space-y-6">
      <section className="t-panel">
        <h1 className="text-t12 font-bold">PORTFOLIO</h1>
        <div className="mt-4 grid grid-cols-2 gap-3 text-t10 sm:grid-cols-4">
          <div className="border border-ink p-2">
            <div className="text-t9 text-muted">Cost basis</div>
            <div className="font-bold tabular-nums">
              ${props.pnl.costBasisUsd}
            </div>
          </div>
          <div className="border border-ink p-2">
            <div className="text-t9 text-muted">Value</div>
            <div className="font-bold tabular-nums">${props.pnl.valueUsd}</div>
          </div>
          <div className="border border-ink p-2">
            <div className="text-t9 text-muted">PnL</div>
            <div className="font-bold tabular-nums">${props.pnl.pnlUsd}</div>
          </div>
          <div className="border border-ink p-2">
            <div className="text-t9 text-muted">PnL %</div>
            <div className="font-bold tabular-nums">{props.pnl.pnlPct}%</div>
          </div>
        </div>
      </section>

      <section className="t-panel">
        <h2 className="t-panel-title">HOLDINGS</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-t10">
            <thead>
              <tr className="border-b border-ink">
                <th className="py-1 pr-4">ASSET</th>
                <th className="py-1 pr-4">AMOUNT</th>
                <th className="py-1 pr-4">AVG COST (USD)</th>
                <th className="py-1 pr-0">VALUE (USD)</th>
              </tr>
            </thead>
            <tbody>
              {props.holdings.map((h) => (
                <tr key={h.assetId} className="border-b border-ink/20">
                  <td className="py-1 pr-4 font-bold">{h.symbol}</td>
                  <td className="py-1 pr-4 tabular-nums">{h.amount}</td>
                  <td className="py-1 pr-4 tabular-nums">${h.avgCostUsd}</td>
                  <td className="py-1 pr-0 tabular-nums">${h.valueUsd}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
