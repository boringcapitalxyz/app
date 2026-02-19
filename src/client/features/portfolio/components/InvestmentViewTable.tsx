import { Link } from '@tanstack/react-router'

import { Identifier } from '@/client/ui/components/Identifier'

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

function HashList(props: { values: Array<string> }) {
  if (!props.values.length) return <span>—</span>
  return (
    <>
      {props.values.map((value, idx) => (
        <span key={`${value}:${idx}`}>
          <Identifier value={value} />
          {idx < props.values.length - 1 ? ', ' : ''}
        </span>
      ))}
    </>
  )
}

function OrderCell(props: { orderId: string | null }) {
  if (!props.orderId) return <span>—</span>
  return (
    <Link to="/orders/$id" params={{ id: props.orderId }} className="t-link">
      <Identifier value={props.orderId} />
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
        {props.point.intentHash ? (
          <Identifier value={props.point.intentHash} />
        ) : (
          '—'
        )}
      </td>
      <td className="px-2 py-1" title={props.point.txHash ?? undefined}>
        {props.point.txHash ? <Identifier value={props.point.txHash} /> : '—'}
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

export function InvestmentViewTable(props: InvestmentViewTableProps) {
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
                  <HashList values={leg.intentHashes} />
                </td>
                <td className="px-2 py-1" title={leg.nearTxHashes.join(', ')}>
                  <HashList values={leg.nearTxHashes} />
                </td>
                <td className="px-2 py-1" title={leg.originTxHashes.join(', ')}>
                  <HashList values={leg.originTxHashes} />
                </td>
                <td
                  className="px-2 py-1"
                  title={leg.destinationTxHashes.join(', ')}
                >
                  <HashList values={leg.destinationTxHashes} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
