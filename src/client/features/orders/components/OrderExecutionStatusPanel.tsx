import { Link } from '@tanstack/react-router'

import { StatusTracker } from './StatusTracker'

import type { PreparedOrderLifecyclePhase } from '@/client/features/orders/hooks/usePreparedOrderLifecycle'
import type { PresentedAppError } from '@/client/ui/state/errorPresenter'
import { AppErrorPanel } from '@/client/ui/components/AppErrorPanel'
import { Identifier } from '@/client/ui/components/Identifier'
import {
  formatRelativeFromNow,
  useRelativeNow,
} from '@/client/ui/lib/relativeTime'

export function OrderExecutionStatusPanel({
  phase,
  status,
  orderId,
  linkedInvestmentId,
  updatedAt,
  isRefreshing,
  error,
}: {
  phase: Exclude<PreparedOrderLifecyclePhase, 'IDLE'>
  status: string | null
  orderId: string | null
  linkedInvestmentId?: string | null
  updatedAt?: Date | null
  isRefreshing?: boolean
  error?: PresentedAppError | null
}) {
  const nowMs = useRelativeNow({
    enabled: Boolean(updatedAt),
    resetKey: orderId,
  })
  const relativeUpdatedAt = formatRelativeFromNow(updatedAt, nowMs, 'past')
  const isFailureStatus =
    status === 'FAILED' ||
    status === 'REFUNDED' ||
    status === 'INCOMPLETE_DEPOSIT'
  const isTerminalSuccess = phase === 'TERMINAL' && status === 'SUCCESS'
  const resolvedStatus =
    phase === 'SUBMITTING' ? 'PROCESSING' : (status ?? 'PENDING_DEPOSIT')

  return (
    <StatusTracker status={resolvedStatus} isRefreshing={isRefreshing}>
      <div className="mt-2 space-y-2 text-t9 text-muted">
        <div>
          {phase === 'SUBMITTING'
            ? 'Submitting order to the relayer…'
            : isTerminalSuccess
              ? 'Execution completed.'
              : isFailureStatus
                ? 'Execution finished with a terminal failure.'
                : 'Execution in progress…'}
        </div>
        {orderId ? (
          <div className="flex items-start justify-between gap-3">
            <span className="font-bold text-ink">Order</span>
            <Identifier value={orderId} className="tabular-nums text-ink" />
          </div>
        ) : null}
        {updatedAt ? (
          <div className="flex items-start justify-between gap-3">
            <span className="font-bold text-ink">Updated</span>
            <span className="font-mono tabular-nums text-ink">
              {relativeUpdatedAt}
            </span>
          </div>
        ) : null}
        {isFailureStatus && linkedInvestmentId ? (
          <div className="flex flex-wrap gap-2">
            <Link
              to="/portfolio/investments/$id"
              params={{ id: linkedInvestmentId }}
              className="t-btn t-btn-primary"
            >
              VIEW INVESTMENT
            </Link>
          </div>
        ) : null}
        {error ? (
          <AppErrorPanel error={error} className="text-red-700" />
        ) : null}
      </div>
    </StatusTracker>
  )
}
