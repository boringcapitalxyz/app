import type { OrderStatus } from '@/shared/domain/types'

const orderedSteps: Array<OrderStatus> = [
  'PENDING_DEPOSIT',
  'KNOWN_DEPOSIT_TX',
  'PROCESSING',
  'SUCCESS',
]

function getProgress(status: OrderStatus): number {
  const idx = orderedSteps.indexOf(status)
  if (idx >= 0) return idx
  return 0
}

export function StatusTracker({ status }: { status: OrderStatus }) {
  const isFailure =
    status === 'FAILED' ||
    status === 'REFUNDED' ||
    status === 'INCOMPLETE_DEPOSIT'
  const isInProgress = !isFailure && status !== 'SUCCESS'

  const progress = getProgress(status)
  const pct = isFailure ? 100 : (progress / (orderedSteps.length - 1)) * 100

  return (
    <section className="t-panel">
      <div className="flex items-center justify-between gap-4">
        <h2 className="t-panel-title">STATUS</h2>
        <span
          className={`t-badge ${
            isFailure
              ? 'text-red-700'
              : status === 'SUCCESS'
                ? ''
                : 'text-muted'
          }`}
        >
          {status}
        </span>
      </div>

      <div className="mt-3 h-2 border border-ink bg-paper">
        <div
          className={`h-full ${isFailure ? 'bg-red-700' : 'bg-ink'} ${
            isInProgress ? 'animate-pulse' : ''
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="mt-3 flex items-center justify-between text-t9 text-muted">
        <span>PENDING_DEPOSIT</span>
        <span>KNOWN_DEPOSIT_TX</span>
        <span>PROCESSING</span>
        <span>SUCCESS</span>
      </div>
    </section>
  )
}
