import { useEffect, useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'

import type { RangeKey } from '@/shared/range'
import { PerformanceChart } from '@/client/features/baskets'
import { useTRPC } from '@/client/integrations/trpc/react'
import { formatReturnPct, formatShortId, formatUtcYMD } from '@/shared/format'
import { rangeKeyFromDays, rangeWindowMs } from '@/shared/range'

export function InvestmentPage({ orderId }: { orderId: string }) {
  const trpc = useTRPC()

  const investmentQuery = useQuery(
    trpc.portfolio.getInvestmentPerformance.queryOptions({ orderId }),
  )

  const data = investmentQuery.data
  const comparison = data?.comparison ?? null
  const investmentStartKey = data?.order.createdAt
    ? formatUtcYMD(data.order.createdAt)
    : null

  const [range, setRange] = useState<RangeKey>('1y')

  useEffect(() => {
    const days = comparison?.days ?? 365
    setRange(rangeKeyFromDays(days))
  }, [comparison?.days])

  const sliced = useMemo(() => {
    if (!comparison) return null

    const allBasket = comparison.basket
    if (allBasket.length === 0) return null

    const startKey = investmentStartKey ?? formatUtcYMD(allBasket[0].t)
    const startPoint =
      allBasket.find((p) => formatUtcYMD(p.t) >= startKey) ?? allBasket[0]
    const startMs = startPoint.t.getTime()

    const nowMs = Date.now()
    const basketUpToNow = allBasket.filter((p) => p.t.getTime() <= nowMs)
    if (basketUpToNow.length === 0) return null
    const endMs = basketUpToNow[basketUpToNow.length - 1].t.getTime()

    const cutoffMs = Math.max(endMs - rangeWindowMs(range), startMs)

    const basket = basketUpToNow.filter((p) => p.t.getTime() >= cutoffMs)
    const benchmarks = comparison.benchmarks.map((s) => ({
      ...s,
      points: s.points.filter((p) => {
        const t = p.t.getTime()
        return t >= cutoffMs && t <= endMs
      }),
    }))

    return { basket, benchmarks }
  }, [comparison, investmentStartKey, range])

  return (
    <main className="mt-4 space-y-6">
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
                  Bought {formatUtcYMD(data.order.createdAt)} • order{' '}
                  <span className="font-mono">
                    {formatShortId(data.order.id)}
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
                    ? formatReturnPct(data.performance.returnPct)
                    : '—'}
                </div>
              </div>
              <div className="border border-ink p-2">
                <div className="text-t9 text-muted">Start</div>
                <div className="font-bold tabular-nums">
                  {data.performance
                    ? formatUtcYMD(data.performance.startAt)
                    : '—'}
                </div>
              </div>
              <div className="border border-ink p-2">
                <div className="text-t9 text-muted">End</div>
                <div className="font-bold tabular-nums">
                  {data.performance
                    ? formatUtcYMD(data.performance.endAt)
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
