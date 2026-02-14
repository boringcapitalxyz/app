import { Link } from '@tanstack/react-router'

import type { BasketPerformanceSummary } from '@/shared/domain/types'
import { formatReturnPct, formatUtcYMD } from '@/shared/format'

type InvestmentSummaryCardsProps = {
  investedUsd: string
  performance: BasketPerformanceSummary | null
  openOrderId: string | null
  closeOrderId: string | null
}

function OrderLinkButton(props: { orderId: string | null; label: string }) {
  if (props.orderId) {
    return (
      <Link
        to="/orders/$id"
        params={{ id: props.orderId }}
        className="t-btn mt-2 block w-full text-center"
      >
        {props.label}
      </Link>
    )
  }

  return (
    <button
      type="button"
      className="t-btn mt-2 block w-full text-center opacity-50"
      disabled
    >
      {props.label}
    </button>
  )
}

export function InvestmentSummaryCards(props: InvestmentSummaryCardsProps) {
  return (
    <div className="grid grid-cols-2 gap-3 text-t10 sm:grid-cols-4">
      <div className="border border-ink p-2">
        <div className="text-t9 text-right text-muted">Invested</div>
        <div className="text-right font-bold tabular-nums">
          ${props.investedUsd}
        </div>
      </div>
      <div className="border border-ink p-2">
        <div className="text-t9 text-right text-muted">Return</div>
        <div className="text-right font-bold tabular-nums">
          {props.performance
            ? formatReturnPct(props.performance.returnPct)
            : '—'}
        </div>
      </div>
      <div className="border border-ink p-2">
        <div className="text-t9 text-right text-muted">Open</div>
        <div className="text-right font-bold tabular-nums">
          {props.performance ? formatUtcYMD(props.performance.startAt) : '—'}
        </div>
        <OrderLinkButton orderId={props.openOrderId} label="Open order" />
      </div>
      <div className="border border-ink p-2">
        <div className="text-t9 text-right text-muted">Close</div>
        <div className="text-right font-bold tabular-nums">
          {props.performance ? formatUtcYMD(props.performance.endAt) : '—'}
        </div>
        <OrderLinkButton orderId={props.closeOrderId} label="Close order" />
      </div>
    </div>
  )
}
