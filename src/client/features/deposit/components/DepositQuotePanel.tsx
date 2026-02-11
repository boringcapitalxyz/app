import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Disclosure,
  DisclosureButton,
  DisclosurePanel,
} from '@headlessui/react'

import { useRelativeDeadline } from './useRelativeDeadline'
import type { DepositQuote, DepositStatus } from '../types'

import { StatusTracker } from '@/client/features/orders'
import { Address } from '@/client/ui/components/Address'

const AUTO_REFRESH_INTERVAL_SEC = 5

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
  const relativeDeadline = useRelativeDeadline(quote.deadline)

  const isFailure =
    statusLabel === 'FAILED' ||
    statusLabel === 'REFUNDED' ||
    statusLabel === 'INCOMPLETE_DEPOSIT'
  const isTerminal = isFailure || statusLabel === 'SUCCESS'
  const shouldAutoRefresh = quote.isLive && !isTerminal

  const didAutoStartRef = useRef(false)
  const [nextCheckInSec, setNextCheckInSec] = useState<number | null>(null)

  useEffect(() => {
    didAutoStartRef.current = false
    setNextCheckInSec(null)
  }, [quote.correlationId])

  const handleRefreshStatus = useCallback(() => {
    if (shouldAutoRefresh) setNextCheckInSec(AUTO_REFRESH_INTERVAL_SEC)
    onRefreshStatus()
  }, [onRefreshStatus, shouldAutoRefresh])

  useEffect(() => {
    if (!quote.isLive) return
    if (didAutoStartRef.current) return
    if (isRefreshingStatus) return
    if (statusLabel !== 'NOT_CHECKED') return

    didAutoStartRef.current = true
    handleRefreshStatus()
  }, [handleRefreshStatus, isRefreshingStatus, quote.isLive, statusLabel])

  useEffect(() => {
    if (!shouldAutoRefresh) {
      setNextCheckInSec(null)
      return
    }

    if (nextCheckInSec === null) {
      setNextCheckInSec(AUTO_REFRESH_INTERVAL_SEC)
    }
  }, [nextCheckInSec, shouldAutoRefresh])

  useEffect(() => {
    if (!shouldAutoRefresh) return
    if (nextCheckInSec === null) return
    if (isRefreshingStatus) return

    if (nextCheckInSec <= 0) {
      handleRefreshStatus()
      return
    }

    const timeoutId = window.setTimeout(() => {
      setNextCheckInSec((prev) => (prev === null ? null : prev - 1))
    }, 1_000)

    return () => window.clearTimeout(timeoutId)
  }, [
    handleRefreshStatus,
    isRefreshingStatus,
    nextCheckInSec,
    shouldAutoRefresh,
  ])

  const showCountdown =
    shouldAutoRefresh && !isRefreshingStatus && nextCheckInSec !== null

  return (
    <StatusTracker
      status={statusLabel}
      isRefreshing={isRefreshingStatus}
      headerRight={
        <button
          type="button"
          className="t-btn inline-flex w-16 items-center justify-center disabled:cursor-not-allowed disabled:opacity-50"
          onClick={handleRefreshStatus}
          disabled={!quote.isLive || isRefreshingStatus}
          aria-label={isRefreshingStatus ? 'Checking status' : 'Refresh status'}
          title={isRefreshingStatus ? 'Checking status' : 'Refresh status'}
        >
          <span className="inline-flex items-center gap-2">
            <span
              className={`shrink-0 text-t12 ${
                isRefreshingStatus
                  ? 'icon-[lucide--loader] animate-spin'
                  : 'icon-[lucide--refresh-cw]'
              }`}
              aria-hidden="true"
            />
            <span
              className={`min-w-[2ch] text-right text-t9 tabular-nums ${
                showCountdown ? 'text-muted' : 'invisible'
              }`}
            >
              {nextCheckInSec ?? 0}
            </span>
          </span>
        </button>
      }
    >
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
                  <span className="truncate">
                    <Address address={quote.intentsAccountId} />
                  </span>
                </div>
                <div className="flex items-start justify-between gap-4">
                  <span className="font-bold">Minimum deposit</span>
                  <span className="truncate tabular-nums">
                    {quote.minAmountInFormatted}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-4">
                  <span className="font-bold">Expires</span>
                  <span className="truncate font-mono" title={quote.deadline}>
                    {relativeDeadline}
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
    </StatusTracker>
  )
}
