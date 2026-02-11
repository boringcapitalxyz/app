import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'

import { QuotePreview } from './QuotePreview'
import { StatusTracker } from './StatusTracker'

import { useTRPC } from '@/client/integrations/trpc/react'
import { Address } from '@/client/ui/components/Address'
import {
  formatRelativeFromNow,
  useRelativeNow,
} from '@/client/ui/lib/relativeTime'
import { formatShortId } from '@/shared/format'

function isFailureStatus(status: string): boolean {
  return (
    status === 'FAILED' ||
    status === 'REFUNDED' ||
    status === 'INCOMPLETE_DEPOSIT'
  )
}

export function OrderPage({ orderId }: { orderId: string }) {
  const trpc = useTRPC()

  const orderQueryOptions = trpc.orders.pollStatus.queryOptions({
    orderId,
  })
  const orderQuery = useQuery({
    ...orderQueryOptions,
    refetchInterval: 2_000,
  })

  const order = orderQuery.data
  const nowMs = useRelativeNow({
    enabled: Boolean(order),
    resetKey: order?.id,
  })
  const relativeOrderUpdatedAt = formatRelativeFromNow(
    order?.updatedAt,
    nowMs,
    'past',
  )

  return (
    <main className="mt-4">
      <h1 className="text-t12 font-bold">ORDER</h1>
      <p className="mt-1 text-t10 text-muted">Track execution status.</p>

      {orderQuery.isLoading ? (
        <div className="mt-4 text-t10">Loading…</div>
      ) : orderQuery.error ? (
        <div className="mt-4 t-panel text-red-700">
          {orderQuery.error.message}
        </div>
      ) : !order ? (
        <div className="mt-4 text-t10">Not found</div>
      ) : (
        <div className="mt-4 grid gap-6 lg:grid-cols-2">
          <div className="space-y-6">
            <StatusTracker
              status={order.status}
              headerRight={
                <div className="flex items-center gap-2">
                  {isFailureStatus(order.status) ? (
                    <Link
                      to="/buckets/$id"
                      params={{ id: order.basketId }}
                      className="t-btn t-btn-primary px-2 py-0.5 text-t9"
                    >
                      RETRY
                    </Link>
                  ) : null}
                  <Link
                    to="/buckets/$id"
                    params={{ id: order.basketId }}
                    className="t-btn px-2 py-0.5 text-t9"
                  >
                    BUCKET
                  </Link>
                </div>
              }
            >
              <div className="mt-2 text-t9 text-muted">
                Updated:{' '}
                <span className="font-mono tabular-nums">
                  {relativeOrderUpdatedAt}
                </span>
              </div>
            </StatusTracker>

            <section className="t-panel">
              <h2 className="t-panel-title">LEGS</h2>
              <ul className="mt-4 space-y-2 text-t10">
                {order.swapLegs.map((leg, idx) => {
                  const quoteLeg = order.quote.legs.at(idx)
                  const label =
                    quoteLeg?.token?.symbol ??
                    quoteLeg?.assetId ??
                    leg.destinationAssetId
                  return (
                    <li
                      key={`${leg.depositAddress}:${idx}`}
                      className="flex items-start justify-between gap-4"
                    >
                      <span className="min-w-0 truncate">{label}</span>
                      <span className="font-mono tabular-nums">
                        {leg.amountInFormatted}
                      </span>
                      <span className="font-bold">{leg.status}</span>
                    </li>
                  )
                })}
              </ul>
            </section>

            <section className="t-panel">
              <h2 className="t-panel-title">DETAILS</h2>
              <div className="mt-3 grid gap-2 text-t10">
                <div className="flex items-start justify-between gap-4">
                  <span className="font-bold">Order</span>
                  <span className="font-mono tabular-nums">{order.id}</span>
                </div>
                <div className="flex items-start justify-between gap-4">
                  <span className="font-bold">Intents</span>
                  <Address address={order.intentsAccountId} copyable />
                </div>

                <div className="border-t border-ink/20 pt-3 text-t9 font-bold text-muted">
                  LEG DETAILS
                </div>

                <div className="space-y-2">
                  {order.swapLegs.map((leg, idx) => {
                    const quoteLeg = order.quote.legs.at(idx)
                    const label =
                      quoteLeg?.token?.symbol ??
                      quoteLeg?.assetId ??
                      leg.destinationAssetId
                    const details = leg.swapDetails
                    const originTxs = details?.originChainTxHashes ?? []
                    const destTxs = details?.destinationChainTxHashes ?? []

                    return (
                      <details
                        key={`${order.id}:${idx}`}
                        className="border border-ink bg-paper p-2"
                      >
                        <summary className="cursor-pointer select-none text-t10 font-bold focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ink">
                          {idx + 1}. {label}{' '}
                          <span className="text-t9 text-muted">
                            [{leg.status}]
                          </span>
                        </summary>

                        <div className="mt-2 grid gap-2 text-t10">
                          <div className="flex items-start justify-between gap-4">
                            <span className="font-bold">Deposit</span>
                            <Address address={leg.depositAddress} copyable />
                          </div>

                          {leg.depositMemo ? (
                            <div className="flex items-start justify-between gap-4">
                              <span className="font-bold">Memo</span>
                              <span className="font-mono tabular-nums">
                                {leg.depositMemo}
                              </span>
                            </div>
                          ) : null}

                          {leg.correlationId ? (
                            <div className="flex items-start justify-between gap-4">
                              <span className="font-bold">Correlation</span>
                              <span className="font-mono tabular-nums">
                                {leg.correlationId}
                              </span>
                            </div>
                          ) : null}

                          {leg.updatedAt ? (
                            <div className="flex items-start justify-between gap-4">
                              <span className="font-bold">Leg updated</span>
                              <span className="font-mono tabular-nums">
                                {formatRelativeFromNow(
                                  leg.updatedAt,
                                  nowMs,
                                  'past',
                                )}
                              </span>
                            </div>
                          ) : null}

                          {details?.refundReason ? (
                            <div className="t-panel text-red-700">
                              {details.refundReason}
                            </div>
                          ) : null}

                          {originTxs.length > 0 ? (
                            <div className="grid gap-1">
                              <div className="text-t9 font-bold text-muted">
                                ORIGIN TX
                              </div>
                              <div className="flex flex-wrap gap-2">
                                {originTxs.map((tx) =>
                                  tx.explorerUrl ? (
                                    <a
                                      key={tx.hash}
                                      href={tx.explorerUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="t-link font-mono tabular-nums"
                                    >
                                      {formatShortId(tx.hash)}
                                    </a>
                                  ) : (
                                    <span
                                      key={tx.hash}
                                      className="font-mono tabular-nums"
                                    >
                                      {formatShortId(tx.hash)}
                                    </span>
                                  ),
                                )}
                              </div>
                            </div>
                          ) : null}

                          {destTxs.length > 0 ? (
                            <div className="grid gap-1">
                              <div className="text-t9 font-bold text-muted">
                                DESTINATION TX
                              </div>
                              <div className="flex flex-wrap gap-2">
                                {destTxs.map((tx) =>
                                  tx.explorerUrl ? (
                                    <a
                                      key={tx.hash}
                                      href={tx.explorerUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="t-link font-mono tabular-nums"
                                    >
                                      {formatShortId(tx.hash)}
                                    </a>
                                  ) : (
                                    <span
                                      key={tx.hash}
                                      className="font-mono tabular-nums"
                                    >
                                      {formatShortId(tx.hash)}
                                    </span>
                                  ),
                                )}
                              </div>
                            </div>
                          ) : null}
                        </div>
                      </details>
                    )
                  })}
                </div>
              </div>
            </section>
          </div>
          <div className="space-y-6">
            <QuotePreview preview={order.quote} />
          </div>
        </div>
      )}
    </main>
  )
}
