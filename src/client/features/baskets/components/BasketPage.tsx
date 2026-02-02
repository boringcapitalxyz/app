import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { BasketDetail } from './BasketDetail'
import { BasketOrderPanel } from './BasketOrderPanel'
import { PerformanceChart } from './PerformanceChart'

import type {
  BasketComponent,
  QuotePreview as QuotePreviewType,
} from '@/shared/domain/types'
import { QuotePreview } from '@/client/features/orders'
import { DepositWidget } from '@/client/features/deposit'
import { useTRPC } from '@/client/integrations/trpc/react'
import { getBasketPageCatalogConfig } from '@/server/mocks/catalog'

type ChartRange = '1d' | '7d' | '1m' | '3m' | '1y'

function chartRangeFromCompareDays(days: number): ChartRange {
  if (days <= 1) return '1d'
  if (days <= 7) return '7d'
  if (days <= 30) return '1m'
  if (days <= 90) return '3m'
  return '1y'
}

export function BasketPage({ basketId }: { basketId: string }) {
  const trpc = useTRPC()

  const pageConfig = useMemo(
    () => getBasketPageCatalogConfig(basketId),
    [basketId],
  )

  const [chartRange, setChartRange] = useState<ChartRange>(() =>
    chartRangeFromCompareDays(pageConfig.compareDays),
  )

  useEffect(() => {
    setChartRange(chartRangeFromCompareDays(pageConfig.compareDays))
  }, [pageConfig.compareDays])

  const basketQuery = useQuery(trpc.baskets.get.queryOptions({ id: basketId }))

  const [orderInputs, setOrderInputs] = useState<{
    fundingTokenId: string
    spendAmount: string
    slippageBps: string
    parsedSlippageBps: number
  } | null>(null)
  const [quotePreview, setQuotePreview] = useState<QuotePreviewType | null>(
    null,
  )
  const [compareComponents, setCompareComponents] =
    useState<Array<BasketComponent> | null>(null)

  useEffect(() => {
    setCompareComponents(null)
    setOrderInputs(null)
    setQuotePreview(null)
  }, [basketId])

  const compareQuery = useQuery(
    trpc.baskets.compare.queryOptions({
      id: basketId,
      range: chartRange,
    }),
  )

  const basket = basketQuery.data?.basket

  const chartBasketPoints = useMemo(() => {
    const data = compareQuery.data
    if (!data) return null

    const componentSeries = data.componentSeries
    const firstSeries = componentSeries.at(0)
    if (!firstSeries) return data.basket

    const weights = compareComponents ?? basket?.components
    if (!weights?.length) return data.basket

    const totalWeightBps = weights.reduce((sum, c) => sum + c.weightBps, 0)
    if (totalWeightBps <= 0) return data.basket

    const weightById = new Map(
      weights.map((c) => [c.assetId, c.weightBps] as const),
    )

    const n = firstSeries.points.length
    if (!componentSeries.every((s) => s.points.length === n)) return data.basket

    const baseById = new Map<string, number>()
    for (const s of componentSeries) {
      const base = s.points[0]?.valueUsd
      if (!Number.isFinite(base) || base <= 0) return data.basket
      baseById.set(s.assetId, base)
    }

    const out: Array<{ t: Date; valueUsd: number }> = []
    for (let i = 0; i < n; i++) {
      const t = firstSeries.points[i].t

      let valueUsd = 0
      for (const s of componentSeries) {
        const w = weightById.get(s.assetId) ?? 0
        if (w <= 0) continue
        const base = baseById.get(s.assetId)
        if (base === undefined) return data.basket
        valueUsd += ((s.points[i].valueUsd / base) * w) / totalWeightBps
      }
      out.push({ t, valueUsd })
    }
    return out
  }, [basket?.components, compareComponents, compareQuery.data])

  return (
    <main className="mt-4">
      {basketQuery.isLoading ? (
        <div className="text-t10">Loading…</div>
      ) : basketQuery.error ? (
        <div className="t-panel text-red-700">{basketQuery.error.message}</div>
      ) : !basket ? (
        <div className="text-t10">Not found</div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-6">
            <BasketDetail
              basket={basket}
              onComponentsChange={setCompareComponents}
            />

            {compareQuery.isLoading ? (
              <div className="t-panel text-t10 text-muted">Loading chart…</div>
            ) : compareQuery.error ? (
              <div className="t-panel text-t10 text-red-700">
                {compareQuery.error.message}
              </div>
            ) : compareQuery.data ? (
              <div className="space-y-1">
                {compareQuery.isFetching ? (
                  <div className="text-t9 text-muted">Updating chart…</div>
                ) : null}
                <PerformanceChart
                  range={chartRange}
                  interval={compareQuery.data.interval}
                  onRangeChange={setChartRange}
                  basketLabel={
                    compareComponents ? `${basket.name} (custom)` : basket.name
                  }
                  basketPoints={chartBasketPoints ?? compareQuery.data.basket}
                  benchmarkSeries={compareQuery.data.benchmarks}
                />
              </div>
            ) : (
              <div className="t-panel text-t10 text-muted">No data</div>
            )}

            <BasketOrderPanel
              basketId={basket.id}
              defaultFundingTokenId={pageConfig.defaultFundingTokenId}
              defaultSpendAmount={pageConfig.defaultSpendAmount}
              defaultSlippageBps={pageConfig.defaultSlippageBps}
              onInputsChange={setOrderInputs}
              onPreviewChange={setQuotePreview}
            />
          </div>

          <div className="space-y-6">
            <DepositWidget
              key={`deposit:${basketId}`}
              prefill={{
                originAssetId: orderInputs?.fundingTokenId,
                amount: orderInputs?.spendAmount,
                slippageBps: orderInputs
                  ? String(orderInputs.parsedSlippageBps)
                  : undefined,
              }}
            />
            {quotePreview ? <QuotePreview preview={quotePreview} /> : null}
          </div>
        </div>
      )}
    </main>
  )
}
