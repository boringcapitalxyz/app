import type { Benchmarks, Holding, PnLSummary } from '@/domain/types'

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

  return (
    <div className="space-y-6">
      <section className="border-2 border-black bg-white p-4 shadow-[4px_4px_0_0_rgba(0,0,0,1)]">
        <h1 className="text-xl font-bold">Portfolio</h1>
        <div className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div className="border border-black bg-amber-50 p-2">
            <div className="text-xs opacity-70">Cost basis</div>
            <div className="font-bold tabular-nums">
              ${props.pnl.costBasisUsd}
            </div>
          </div>
          <div className="border border-black bg-amber-50 p-2">
            <div className="text-xs opacity-70">Value</div>
            <div className="font-bold tabular-nums">${props.pnl.valueUsd}</div>
          </div>
          <div className="border border-black bg-amber-50 p-2">
            <div className="text-xs opacity-70">PnL</div>
            <div className="font-bold tabular-nums">${props.pnl.pnlUsd}</div>
          </div>
          <div className="border border-black bg-amber-50 p-2">
            <div className="text-xs opacity-70">PnL %</div>
            <div className="font-bold tabular-nums">{props.pnl.pnlPct}%</div>
          </div>
        </div>
      </section>

      <section className="border-2 border-black bg-white p-4 shadow-[4px_4px_0_0_rgba(0,0,0,1)]">
        <h2 className="text-lg font-bold">Holdings</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b-2 border-black">
                <th className="py-2 pr-4">Asset</th>
                <th className="py-2 pr-4">Amount</th>
                <th className="py-2 pr-4">Avg cost (USD)</th>
                <th className="py-2 pr-0">Value (USD)</th>
              </tr>
            </thead>
            <tbody>
              {props.holdings.map((h) => (
                <tr key={h.assetId} className="border-b border-black/20">
                  <td className="py-2 pr-4 font-bold">{h.symbol}</td>
                  <td className="py-2 pr-4 tabular-nums">{h.amount}</td>
                  <td className="py-2 pr-4 tabular-nums">${h.avgCostUsd}</td>
                  <td className="py-2 pr-0 tabular-nums">${h.valueUsd}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="border-2 border-black bg-white p-4 shadow-[4px_4px_0_0_rgba(0,0,0,1)]">
        <h2 className="text-lg font-bold">Benchmarks (latest)</h2>
        <div className="mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <div className="border border-black bg-amber-50 p-2">
            <div className="text-xs opacity-70">BTC</div>
            <div className="font-bold tabular-nums">
              {lastBtc ? `$${lastBtc.valueUsd.toFixed(2)}` : '—'}
            </div>
          </div>
          <div className="border border-black bg-amber-50 p-2">
            <div className="text-xs opacity-70">S&P 500 (proxy)</div>
            <div className="font-bold tabular-nums">
              {lastSp ? `$${lastSp.valueUsd.toFixed(2)}` : '—'}
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
