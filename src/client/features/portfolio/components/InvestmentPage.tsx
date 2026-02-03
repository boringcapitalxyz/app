import { useEffect, useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'

import { PerformanceChart } from '@/client/features/baskets'
import { useTRPC } from '@/client/integrations/trpc/react'

type RangeKey = '1d' | '7d' | '1m' | '3m' | '1y'

const DAY_MS = 24 * 60 * 60 * 1000

function rangeFromDays(days: number): RangeKey {
  if (days <= 1) return '1d'
  if (days <= 7) return '7d'
  if (days <= 30) return '1m'
  if (days <= 90) return '3m'
  return '1y'
}

function windowMs(range: RangeKey): number {
  switch (range) {
    case '1d':
      return 1 * DAY_MS
    case '7d':
      return 7 * DAY_MS
    case '1m':
      return 30 * DAY_MS
    case '3m':
      return 90 * DAY_MS
    case '1y':
      return 365 * DAY_MS
  }
}

function fmtReturnPct(returnPct: number): string {
  const v = returnPct * 100
  const sign = v > 0 ? '+' : ''
  return `${sign}${v.toFixed(2)}%`
}

export function InvestmentPage({ orderId }: { orderId: string }) {
  const trpc = useTRPC()

  const investmentQuery = useQuery(
    trpc.portfolio.getInvestmentPerformance.queryOptions({ orderId }),
  )

  const data = investmentQuery.data
  const comparison = data?.comparison ?? null

  const [range, setRange] = useState<RangeKey>('1y')

  useEffect(() => {
    const days = comparison?.days ?? 365
    setRange(rangeFromDays(days))
  }, [comparison?.days])

  const sliced = useMemo(() => {
    if (!comparison) return null

    const allBasket = comparison.basket
    if (allBasket.length === 0) return null
    const last = allBasket[allBasket.length - 1]

    const cutoffMs = last.t.getTime() - windowMs(range)

    const basket = allBasket.filter((p) => p.t.getTime() >= cutoffMs)
    const benchmarks = comparison.benchmarks.map((s) => ({
      ...s,
      points: s.points.filter((p) => p.t.getTime() >= cutoffMs),
    }))

    return { basket, benchmarks }
  }, [comparison, range])

  return (
    <main className="mt-4 space-y-6">
      <section className="t-panel">
        <h1 className="text-t12 font-bold">INVESTMENT</h1>
        <p className="mt-1 text-t10 text-muted">
          Theoretical performance from the basket composition at buy time.
        </p>
      </section>

      {investmentQuery.isLoading ? (
        <div className="text-t10">Loading…</div>
      ) : investmentQuery.error ? (
        <div className="t-panel text-red-700">
          {investmentQuery.error.message}
        </div>
      ) : !data ? (
        <div className="text-t10">Not found</div>
      ) : (
        <>
          <section className="t-panel">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate text-t11 font-bold">
                  {data.basketName}
                </div>
                <div className="mt-1 text-t9 text-muted">
                  Bought {data.order.createdAt.toISOString().slice(0, 10)} •
                  order{' '}
                  <span className="font-mono">
                    {data.order.id.slice(0, 8)}…
                  </span>
                </div>
              </div>

              <div className="flex shrink-0 items-start gap-2">
                <Link
                  to="/orders/$id"
                  params={{ id: data.order.id }}
                  className="t-btn"
                >
                  View order
                </Link>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 text-t10 sm:grid-cols-4">
              <div className="border border-ink p-2">
                <div className="text-t9 text-muted">Invested</div>
                <div className="font-bold tabular-nums">
                  ${data.investedUsd}
                </div>
              </div>
              <div className="border border-ink p-2">
                <div className="text-t9 text-muted">Return</div>
                <div className="font-bold tabular-nums">
                  {data.performance
                    ? fmtReturnPct(data.performance.returnPct)
                    : '—'}
                </div>
              </div>
              <div className="border border-ink p-2">
                <div className="text-t9 text-muted">Start</div>
                <div className="font-bold tabular-nums">
                  {data.performance
                    ? data.performance.startAt.toISOString().slice(0, 10)
                    : '—'}
                </div>
              </div>
              <div className="border border-ink p-2">
                <div className="text-t9 text-muted">End</div>
                <div className="font-bold tabular-nums">
                  {data.performance
                    ? data.performance.endAt.toISOString().slice(0, 10)
                    : '—'}
                </div>
              </div>
            </div>
          </section>

          {!comparison || !sliced ? (
            <div className="t-panel text-t10 text-muted">
              No performance data
            </div>
          ) : (
            <PerformanceChart
              title="PERFORMANCE (START = 1.00)"
              range={range}
              interval={comparison.interval}
              onRangeChange={setRange}
              basketLabel={data.basketName}
              basketPoints={sliced.basket}
              benchmarkSeries={sliced.benchmarks}
            />
          )}
        </>
      )}
    </main>
  )
}
