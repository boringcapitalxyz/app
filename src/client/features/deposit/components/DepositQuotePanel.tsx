import {
  Disclosure,
  DisclosureButton,
  DisclosurePanel,
} from '@headlessui/react'

import type { DepositQuote, DepositStatus } from '../types'

const orderedSteps = [
  'PENDING_DEPOSIT',
  'KNOWN_DEPOSIT_TX',
  'PROCESSING',
  'SUCCESS',
] as const

function getProgress(status: string): number {
  const idx = orderedSteps.indexOf(status as (typeof orderedSteps)[number])
  if (idx >= 0) return idx
  return 0
}

export function DepositQuotePanel({
  onRefreshStatus,
  isRefreshingStatus,
  quote,
  status,
}: {
  quote: DepositQuote
  onRefreshStatus: () => void
  isRefreshingStatus: boolean
  status: DepositStatus | null
}) {
  const statusLabel = status?.status ?? 'NOT_CHECKED'

  const isFailure =
    statusLabel === 'FAILED' ||
    statusLabel === 'REFUNDED' ||
    statusLabel === 'INCOMPLETE_DEPOSIT'
  const isInProgress =
    !isFailure && statusLabel !== 'SUCCESS' && statusLabel !== 'NOT_CHECKED'

  const progress = getProgress(statusLabel)
  const pct = isFailure ? 100 : (progress / (orderedSteps.length - 1)) * 100

  return (
    <section className="t-panel">
      <div className="flex items-center justify-between gap-4">
        <h2 className="t-panel-title">STATUS</h2>
        <div className="flex items-center gap-2">
          <span
            className={`t-badge ${
              isFailure
                ? 'text-red-700'
                : statusLabel === 'SUCCESS'
                  ? ''
                  : 'text-muted'
            }`}
          >
            {statusLabel}
          </span>
          <button
            type="button"
            className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
            onClick={onRefreshStatus}
            disabled={!quote.isLive || isRefreshingStatus}
          >
            {isRefreshingStatus ? 'Checking…' : 'Refresh'}
          </button>
        </div>
      </div>

      <div className="mt-3 h-2 border border-ink bg-paper">
        <div
          className={`h-full ${isFailure ? 'bg-red-700' : 'bg-ink'} ${
            isInProgress || isRefreshingStatus ? 'animate-pulse' : ''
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

      {status?.updatedAt ? (
        <div className="mt-2 text-t9 text-muted">
          Updated: <span className="font-mono">{status.updatedAt}</span>
        </div>
      ) : null}

      <Disclosure defaultOpen={false} as="div" className="mt-4">
        {({ open }) => (
          <>
            <DisclosureButton className="t-btn flex w-full items-center justify-between gap-3">
              <span>QUOTE DETAILS</span>
              <span className="text-t9 text-muted">{open ? '−' : '+'}</span>
            </DisclosureButton>
            <DisclosurePanel className="mt-2 border border-ink bg-paper p-2 text-t10">
              <div className="grid gap-2">
                <div className="flex items-start justify-between gap-4">
                  <span className="font-bold">Deposit type</span>
                  <span className="truncate">{quote.depositType}</span>
                </div>
                <div className="flex items-start justify-between gap-4">
                  <span className="font-bold">Recipient (Intents)</span>
                  <span className="truncate">{quote.intentsAccountId}</span>
                </div>
                <div className="flex items-start justify-between gap-4">
                  <span className="font-bold">Minimum deposit</span>
                  <span className="truncate tabular-nums">
                    {quote.minAmountInFormatted}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-4">
                  <span className="font-bold">Correlation</span>
                  <span className="truncate font-mono">
                    {quote.correlationId}
                  </span>
                </div>
              </div>
            </DisclosurePanel>
          </>
        )}
      </Disclosure>
    </section>
  )
}
