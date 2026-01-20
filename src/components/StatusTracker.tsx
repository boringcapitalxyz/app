import type { OrderStatus } from '@/domain/types'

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

  const progress = getProgress(status)
  const pct = isFailure ? 100 : (progress / (orderedSteps.length - 1)) * 100

  return (
    <section className="border-2 border-black bg-white p-4 shadow-[4px_4px_0_0_rgba(0,0,0,1)]">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-lg font-bold">Status</h2>
        <span
          className={`border border-black px-2 py-1 text-xs font-bold ${
            isFailure
              ? 'bg-red-200'
              : status === 'SUCCESS'
                ? 'bg-green-200'
                : 'bg-amber-100'
          }`}
        >
          {status}
        </span>
      </div>

      <div className="mt-4 h-4 border-2 border-black bg-amber-50">
        <div
          className={`h-full ${isFailure ? 'bg-red-400' : 'bg-black'}`}
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="mt-3 flex items-center justify-between text-xs opacity-80">
        <span>PENDING_DEPOSIT</span>
        <span>KNOWN_DEPOSIT_TX</span>
        <span>PROCESSING</span>
        <span>SUCCESS</span>
      </div>
    </section>
  )
}
