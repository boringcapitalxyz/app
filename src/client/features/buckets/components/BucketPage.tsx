import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery } from '@tanstack/react-query'

import { BucketDetail } from './BucketDetail'
import { PerformanceChart } from './PerformanceChart'

import type { BucketComponent } from '@/shared/domain/types'
import { useAppAuth } from '@/client/integrations/auth/useAppAuth'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useAccount, useWallet } from '@/client/integrations/wallet'
import { requestConnectWalletOpen } from '@/client/ui/layout/connectWalletEvents'
import { requestVerifyBackendOpen } from '@/client/ui/layout/verifyBackendEvents'

type ChartRange = '1d' | '7d' | '1m' | '3m' | '1y'

function chartRangeFromCompareDays(days: number): ChartRange {
  if (days <= 1) return '1d'
  if (days <= 7) return '7d'
  if (days <= 30) return '1m'
  if (days <= 90) return '3m'
  return '1y'
}

export function BucketPage({ bucketId }: { bucketId: string }) {
  const trpc = useTRPC()
  const navigate = useNavigate()
  const account = useAccount()
  const wallet = useWallet()
  const auth = useAppAuth()

  const bucketQuery = useQuery(trpc.buckets.get.queryOptions({ id: bucketId }))
  const pageConfig = bucketQuery.data?.pageConfig

  const [chartRange, setChartRange] = useState<ChartRange>(() =>
    chartRangeFromCompareDays(pageConfig?.compareDays ?? 365),
  )

  useEffect(() => {
    const compareDays = pageConfig?.compareDays ?? 365
    setChartRange(chartRangeFromCompareDays(compareDays))
  }, [pageConfig?.compareDays])

  const [compareComponents, setCompareComponents] =
    useState<Array<BucketComponent> | null>(null)

  useEffect(() => {
    setCompareComponents(null)
  }, [bucketId])

  const compareQuery = useQuery(
    trpc.buckets.compare.queryOptions({
      id: bucketId,
      range: chartRange,
    }),
  )

  const bucket = bucketQuery.data?.bucket

  const chartBucketPoints = useMemo(() => {
    const data = compareQuery.data
    if (!data) return null

    const componentSeries = data.componentSeries
    const firstSeries = componentSeries.at(0)
    if (!firstSeries) return data.bucket

    const weights = compareComponents ?? bucket?.components
    if (!weights?.length) return data.bucket

    const totalWeightBps = weights.reduce((sum, c) => sum + c.weightBps, 0)
    if (totalWeightBps <= 0) return data.bucket

    const weightById = new Map(
      weights.map((c) => [c.assetId, c.weightBps] as const),
    )

    const n = firstSeries.points.length
    if (!componentSeries.every((s) => s.points.length === n)) return data.bucket

    const baseById = new Map<string, number>()
    for (const s of componentSeries) {
      const base = s.points[0]?.valueUsd
      if (!Number.isFinite(base) || base <= 0) return data.bucket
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
        if (base === undefined) return data.bucket
        valueUsd += ((s.points[i].valueUsd / base) * w) / totalWeightBps
      }
      out.push({ t, valueUsd })
    }
    return out
  }, [bucket?.components, compareComponents, compareQuery.data])

  const startInvestmentMutation = useMutation({
    ...trpc.portfolio.createInvestment.mutationOptions(),
  })

  const startInvestmentBlockedReason = useMemo(() => {
    if (!account.canMutate) {
      return 'Read-only view mode is active. Exit view mode to start an investment.'
    }
    if (!wallet.state.chainType || !wallet.state.address) {
      return 'Connect your wallet to start an investment.'
    }
    if (auth.isLoading) {
      return 'Checking verification…'
    }
    if (!auth.isLoggedIn) {
      return 'Verify your connected wallet to start an investment.'
    }
    return null
  }, [
    account.canMutate,
    auth.isLoading,
    auth.isLoggedIn,
    wallet.state.address,
    wallet.state.chainType,
  ])

  return (
    <main className="mt-4">
      {bucketQuery.isPending ? (
        <div className="text-t10">Loading…</div>
      ) : bucketQuery.error ? (
        <div className="t-panel text-red-700">{bucketQuery.error.message}</div>
      ) : !bucket ? (
        <div className="text-t10">Not found</div>
      ) : (
        <div className="space-y-6">
          <BucketDetail
            bucket={bucket}
            onComponentsChange={setCompareComponents}
          />

          {compareQuery.isPending ? (
            <div className="t-panel text-t10 text-muted">Loading chart…</div>
          ) : compareQuery.error ? (
            <div className="t-panel text-t10 text-red-700">
              {compareQuery.error.message}
            </div>
          ) : (
            <div className="space-y-1">
              {compareQuery.isFetching ? (
                <div className="text-t9 text-muted">Updating chart…</div>
              ) : null}
              <PerformanceChart
                range={chartRange}
                interval={compareQuery.data.interval}
                onRangeChange={setChartRange}
                bucketLabel={
                  compareComponents ? `${bucket.name} (custom)` : bucket.name
                }
                bucketPoints={chartBucketPoints ?? compareQuery.data.bucket}
                benchmarkSeries={compareQuery.data.benchmarks}
              />
            </div>
          )}

          <section className="t-panel">
            <h2 className="t-panel-title">START INVESTMENT</h2>
            <div className="mt-2 text-t10 text-muted">
              Create a draft investment and continue on its dedicated page.
            </div>
            <button
              type="button"
              className="t-btn t-btn-primary mt-3"
              disabled={startInvestmentMutation.isPending || auth.isLoading}
              onClick={() => {
                if (!wallet.state.chainType || !wallet.state.address) {
                  requestConnectWalletOpen()
                  return
                }
                if (!account.canMutate || !auth.isLoggedIn) {
                  requestVerifyBackendOpen()
                  return
                }

                startInvestmentMutation
                  .mutateAsync({
                    bucketId,
                    components: (compareComponents ?? bucket.components).map(
                      (component) => ({
                        assetId: component.assetId,
                        weightBps: component.weightBps,
                      }),
                    ),
                  })
                  .then((result) =>
                    navigate({
                      to: '/portfolio/investments/$id',
                      params: { id: result.investmentId },
                    }),
                  )
                  .catch(() => undefined)
              }}
            >
              {startInvestmentMutation.isPending
                ? 'CREATING…'
                : 'START INVESTMENT'}
            </button>
            {startInvestmentBlockedReason ? (
              <div className="mt-2 text-t9 text-muted">
                {startInvestmentBlockedReason}
              </div>
            ) : null}
            {startInvestmentMutation.error ? (
              <div className="mt-2 text-t9 text-red-700">
                {startInvestmentMutation.error.message}
              </div>
            ) : null}
          </section>
        </div>
      )}
    </main>
  )
}
