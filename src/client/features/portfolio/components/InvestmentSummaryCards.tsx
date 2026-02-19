import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'

import type { BucketPerformanceSummary } from '@/shared/domain/types'
import { formatSignedPnlPctFromReturn } from '@/client/ui/lib/pnlDisplay'
import { formatUtcYMD } from '@/shared/format'

type InvestmentSummaryCardsProps = {
  investedUsd: string
  performance: BucketPerformanceSummary | null
  openAt: Date | null
  closeAt: Date | null
  openOrderId: string | null
  closeOrderId: string | null
}

type OrderLinkButtonProps = {
  orderId: string | null
  label: string
  flushBottom?: boolean
  ghost?: boolean
}

function OrderLinkButton(props: OrderLinkButtonProps) {
  const buttonClassName = [
    't-btn',
    props.ghost ? 't-btn-ghost' : '',
    props.flushBottom
      ? 'block w-full border-x-0 border-b-0 px-0 py-0 text-center text-t9'
      : 'mt-2 block w-full text-center',
  ]
    .filter(Boolean)
    .join(' ')

  if (props.orderId) {
    return (
      <Link
        to="/orders/$id"
        params={{ id: props.orderId }}
        className={buttonClassName}
      >
        {props.label}
      </Link>
    )
  }

  return (
    <button
      type="button"
      className={`${buttonClassName} cursor-not-allowed opacity-50 hover:bg-transparent`}
      disabled
    >
      {props.label}
    </button>
  )
}

function SummaryCard(props: {
  label: string
  value: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="flex h-full flex-col border border-ink">
      <div className="flex-1 p-2">
        <div className="text-t9 text-right uppercase tracking-wide text-muted">
          {props.label}
        </div>
        <div className="mt-1 text-right font-bold tabular-nums">
          {props.value}
        </div>
      </div>
      {props.action}
    </div>
  )
}

export function InvestmentSummaryCards(props: InvestmentSummaryCardsProps) {
  return (
    <div className="grid grid-cols-2 gap-3 text-t10 sm:grid-cols-4">
      <SummaryCard label="Invested" value={`$${props.investedUsd}`} />
      <SummaryCard
        label="Return"
        value={
          props.performance
            ? formatSignedPnlPctFromReturn(props.performance.returnPct)
            : '—'
        }
      />
      <SummaryCard
        label="Open"
        value={props.openAt ? formatUtcYMD(props.openAt) : '—'}
        action={
          <OrderLinkButton
            orderId={props.openOrderId}
            label="view order →"
            flushBottom
            ghost
          />
        }
      />
      <SummaryCard
        label="Close"
        value={props.closeAt ? formatUtcYMD(props.closeAt) : '—'}
        action={
          <OrderLinkButton
            orderId={props.closeOrderId}
            label="view order →"
            flushBottom
            ghost
          />
        }
      />
    </div>
  )
}
