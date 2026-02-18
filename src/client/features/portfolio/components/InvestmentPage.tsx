import { useMemo } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'

import { InvestmentAssetBreakdownTable } from './InvestmentAssetBreakdownTable'
import { InvestmentSummaryCards } from './InvestmentSummaryCards'
import {
  buildInvestmentAssetPerformanceRows,
  sliceComparisonToOpenCloseWindow,
} from './investmentPerformance'

import { PerformanceChart } from '@/client/features/buckets'
import { useTRPC } from '@/client/integrations/trpc/react'
import { formatShortId } from '@/shared/format'

type InvestmentLifecyclePoint = {
  intentHash: string | null
  txHash: string | null
  blockHeight: number | null
  blockTimestamp: Date | null
}

type InvestmentLifecycleLeg = {
  legIndex: number
  status: string
  intentHashes: Array<string>
  nearTxHashes: Array<string>
  originTxHashes: Array<string>
  destinationTxHashes: Array<string>
}

type InvestmentViewTableProps = {
  lifecycle: {
    openAt: Date | null
    closeAt: Date | null
    open: InvestmentLifecyclePoint
    close: InvestmentLifecyclePoint
    legs: Array<InvestmentLifecycleLeg>
  }
  openOrderId: string | null
  closeOrderId: string | null
}

function fmtUtc(value: Date | null): string {
  return value ? value.toISOString() : '—'
}

function fmtHash(value: string | null): string {
  return value ? formatShortId(value, 12) : '—'
}

function joinHashes(values: Array<string>): string {
  if (!values.length) return '—'
  return values.map((value) => formatShortId(value, 10)).join(', ')
}

function OrderCell(props: { orderId: string | null }) {
  if (!props.orderId) return <span>—</span>
  return (
    <Link to="/orders/$id" params={{ id: props.orderId }} className="t-link">
      {formatShortId(props.orderId)}
    </Link>
  )
}

function PointRow(props: {
  label: string
  at: Date | null
  point: InvestmentLifecyclePoint
  orderId: string | null
}) {
  return (
    <tr className="border-b border-ink/20">
      <td className="px-2 py-1 uppercase">{props.label}</td>
      <td className="px-2 py-1 tabular-nums">{fmtUtc(props.at)}</td>
      <td className="px-2 py-1" title={props.point.intentHash ?? undefined}>
        {fmtHash(props.point.intentHash)}
      </td>
      <td className="px-2 py-1" title={props.point.txHash ?? undefined}>
        {fmtHash(props.point.txHash)}
      </td>
      <td className="px-2 py-1 tabular-nums">
        {props.point.blockHeight ?? '—'}
      </td>
      <td className="px-2 py-1 tabular-nums">
        {fmtUtc(props.point.blockTimestamp)}
      </td>
      <td className="px-2 py-1">
        <OrderCell orderId={props.orderId} />
      </td>
    </tr>
  )
}

function InvestmentViewTable(props: InvestmentViewTableProps) {
  return (
    <section className="t-panel">
      <h2 className="text-t9 uppercase tracking-wide text-muted">
        Investment View
      </h2>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full border border-ink text-left text-t9">
          <thead>
            <tr className="border-b border-ink/30 bg-paper">
              <th className="px-2 py-1 font-normal uppercase">Phase</th>
              <th className="px-2 py-1 font-normal uppercase">Settled At</th>
              <th className="px-2 py-1 font-normal uppercase">Intent Hash</th>
              <th className="px-2 py-1 font-normal uppercase">Tx Hash</th>
              <th className="px-2 py-1 font-normal uppercase">Block</th>
              <th className="px-2 py-1 font-normal uppercase">Block Time</th>
              <th className="px-2 py-1 font-normal uppercase">Order</th>
            </tr>
          </thead>
          <tbody>
            <PointRow
              label="Open"
              at={props.lifecycle.openAt}
              point={props.lifecycle.open}
              orderId={props.openOrderId}
            />
            <PointRow
              label="Close"
              at={props.lifecycle.closeAt}
              point={props.lifecycle.close}
              orderId={props.closeOrderId}
            />
          </tbody>
        </table>
      </div>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full border border-ink text-left text-t9">
          <thead>
            <tr className="border-b border-ink/30 bg-paper">
              <th className="px-2 py-1 font-normal uppercase">Leg</th>
              <th className="px-2 py-1 font-normal uppercase">Status</th>
              <th className="px-2 py-1 font-normal uppercase">Intent Hashes</th>
              <th className="px-2 py-1 font-normal uppercase">Near Tx</th>
              <th className="px-2 py-1 font-normal uppercase">Origin Tx</th>
              <th className="px-2 py-1 font-normal uppercase">Dest Tx</th>
            </tr>
          </thead>
          <tbody>
            {props.lifecycle.legs.map((leg) => (
              <tr key={leg.legIndex} className="border-b border-ink/20">
                <td className="px-2 py-1 tabular-nums">{leg.legIndex}</td>
                <td className="px-2 py-1">{leg.status}</td>
                <td className="px-2 py-1" title={leg.intentHashes.join(', ')}>
                  {joinHashes(leg.intentHashes)}
                </td>
                <td className="px-2 py-1" title={leg.nearTxHashes.join(', ')}>
                  {joinHashes(leg.nearTxHashes)}
                </td>
                <td className="px-2 py-1" title={leg.originTxHashes.join(', ')}>
                  {joinHashes(leg.originTxHashes)}
                </td>
                <td
                  className="px-2 py-1"
                  title={leg.destinationTxHashes.join(', ')}
                >
                  {joinHashes(leg.destinationTxHashes)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function InvestmentPage({ orderId }: { orderId: string }) {
  const trpc = useTRPC()

  const investmentQuery = useQuery(
    trpc.portfolio.getInvestmentPerformance.queryOptions({ orderId }),
  )

  const data = investmentQuery.data

  const sliced = useMemo(() => {
    if (!data) return null

    return sliceComparisonToOpenCloseWindow({
      comparison: data.comparison,
      performanceStartAt: data.lifecycle.openAt ?? data.performance?.startAt,
      performanceEndAt: data.lifecycle.closeAt,
      orderCreatedAt: data.order.createdAt,
    })
  }, [
    data?.comparison,
    data?.lifecycle.closeAt,
    data?.lifecycle.openAt,
    data?.order.createdAt,
    data?.performance?.startAt,
  ])

  const assetRows = useMemo(() => {
    if (!data) return []

    return buildInvestmentAssetPerformanceRows({
      legs: data.order.quote.legs,
      swapLegs: data.order.swapLegs,
      componentSeries: sliced?.componentSeries ?? [],
    })
  }, [data?.order.quote.legs, data?.order.swapLegs, sliced?.componentSeries])

  const summaryCards = data ? (
    <InvestmentSummaryCards
      investedUsd={data.investedUsd}
      performance={data.performance}
      openAt={data.lifecycle.openAt}
      closeAt={data.lifecycle.closeAt}
      openOrderId={data.openOrderId}
      closeOrderId={data.closeOrderId ?? null}
    />
  ) : null

  if (investmentQuery.isLoading) {
    return (
      <main className="mt-4 space-y-6">
        <div className="text-t10">Loading…</div>
      </main>
    )
  }

  if (investmentQuery.error) {
    return (
      <main className="mt-4 space-y-6">
        <div className="t-panel text-red-700">
          {investmentQuery.error.message}
        </div>
      </main>
    )
  }

  if (!data) {
    return (
      <main className="mt-4 space-y-6">
        <div className="text-t10">Not found</div>
      </main>
    )
  }

  const relativeChange = data.performance?.returnPct ?? null
  const headerOpenPrice = sliced?.bucket[0]?.valueUsd ?? null
  const headerClosePrice = sliced?.bucket.at(-1)?.valueUsd ?? null
  const headerCloseLabel: 'CLOSE' | 'NOW' = data.lifecycle.closeAt
    ? 'CLOSE'
    : 'NOW'

  return (
    <main className="mt-4 space-y-6">
      <InvestmentAssetBreakdownTable
        bucketName={data.bucketName}
        relativeChange={relativeChange}
        assetRows={assetRows}
        headerOpenPrice={headerOpenPrice}
        headerClosePrice={headerClosePrice}
        headerCloseLabel={headerCloseLabel}
      />

      {!data.comparison || !sliced ? (
        <div className="t-panel">
          {summaryCards}
          <div className="mt-3 text-t10 text-muted">No performance data</div>
        </div>
      ) : (
        <PerformanceChart
          title="PERFORMANCE (OPEN = 1.00)"
          topContent={summaryCards}
          range={sliced.range}
          interval={data.comparison.interval}
          onRangeChange={() => undefined}
          showRangeControls={false}
          bucketLabel={data.bucketName}
          bucketPoints={sliced.bucket}
          benchmarkSeries={sliced.benchmarks}
        />
      )}

      <InvestmentViewTable
        lifecycle={data.lifecycle}
        openOrderId={data.openOrderId}
        closeOrderId={data.closeOrderId ?? null}
      />
    </main>
  )
}
