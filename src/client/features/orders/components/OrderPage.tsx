import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'

import { QuotePreview } from './QuotePreview'
import { StatusTracker } from './StatusTracker'

import { useTRPC } from '@/client/integrations/trpc/react'
import { AppErrorPanel } from '@/client/ui/components/AppErrorPanel'
import { Address } from '@/client/ui/components/Address'
import { Identifier } from '@/client/ui/components/Identifier'
import { TokenAmount } from '@/client/ui/components/TokenAmount'
import {
  formatRelativeFromNow,
  useRelativeNow,
} from '@/client/ui/lib/relativeTime'

function isFailureStatus(status: string): boolean {
  return (
    status === 'FAILED' ||
    status === 'REFUNDED' ||
    status === 'INCOMPLETE_DEPOSIT'
  )
}

const SUCCESS_REDIRECT_SECONDS = 5

export function OrderPage({
  orderId,
  enableSuccessCountdownRedirect,
}: {
  orderId: string
  enableSuccessCountdownRedirect: boolean
}) {
  const trpc = useTRPC()
  const navigate = useNavigate()
  const [redirectSecondsLeft, setRedirectSecondsLeft] = useState<number | null>(
    null,
  )
  const redirectedOrderIdRef = useRef<string | null>(null)

  const orderQueryOptions = trpc.orders.getPersistedSnapshot.queryOptions({
    orderId,
  })
  const orderQuery = useQuery({
    ...orderQueryOptions,
    refetchInterval: (query) =>
      query.state.data?.status === 'SUCCESS' ? false : 2_000,
  })

  const order = orderQuery.data
  const isCloseOrder = order?.quote.kind === 'EXIT'
  const isRebalanceOrder = order?.quote.kind === 'REBALANCE'
  const orderTypeLabel = isCloseOrder
    ? 'CLOSE'
    : isRebalanceOrder
      ? 'REBALANCE'
      : 'OPEN'
  const linkedInvestmentId = order?.investmentId ?? null

  const successInvestmentId =
    order?.status === 'SUCCESS' &&
    enableSuccessCountdownRedirect &&
    linkedInvestmentId
      ? linkedInvestmentId
      : null
  const nowMs = useRelativeNow({
    enabled: Boolean(order),
    resetKey: order?.id,
  })
  const relativeOrderUpdatedAt = formatRelativeFromNow(
    order?.updatedAt,
    nowMs,
    'past',
  )
  const isInitialLoad = orderQuery.isPending && !order

  useEffect(() => {
    if (!successInvestmentId) {
      setRedirectSecondsLeft(null)
      redirectedOrderIdRef.current = null
      return
    }

    setRedirectSecondsLeft(SUCCESS_REDIRECT_SECONDS)
    redirectedOrderIdRef.current = null
  }, [successInvestmentId])

  useEffect(() => {
    if (!successInvestmentId) return
    if (redirectedOrderIdRef.current === successInvestmentId) return
    if (redirectSecondsLeft === null) return

    if (redirectSecondsLeft <= 0) {
      redirectedOrderIdRef.current = successInvestmentId
      void navigate({
        to: '/portfolio/investments/$id',
        params: { id: successInvestmentId },
      })
      return
    }

    const timeoutId = window.setTimeout(() => {
      setRedirectSecondsLeft((current) => {
        if (current === null) return null
        return Math.max(0, current - 1)
      })
    }, 1_000)

    return () => window.clearTimeout(timeoutId)
  }, [successInvestmentId, redirectSecondsLeft, navigate])

  return (
    <main className="t-page">
      <h1 className="t-page-title">
        {order ? `ORDER [${orderTypeLabel}]` : 'ORDER'}
      </h1>
      <p className="t-page-subtitle">Latest persisted execution state.</p>

      {isInitialLoad ? (
        <div className="mt-4 text-t10">Loading…</div>
      ) : orderQuery.error && !order ? (
        <AppErrorPanel error={orderQuery.error} className="mt-4" />
      ) : !order ? (
        <div className="mt-4 text-t10">Not found</div>
      ) : (
        <div className="mt-4 grid gap-6 lg:grid-cols-2">
          <div className="space-y-6">
            <StatusTracker
              status={order.status}
              headerRight={
                isFailureStatus(order.status) ? (
                  isCloseOrder || isRebalanceOrder ? (
                    linkedInvestmentId ? (
                      <Link
                        to="/portfolio/investments/$id"
                        params={{ id: linkedInvestmentId }}
                        className="t-btn t-btn-primary px-2 py-0.5 text-t9"
                      >
                        VIEW INVESTMENT
                      </Link>
                    ) : null
                  ) : (
                    <Link
                      to="/portfolio/investments/$id"
                      params={{ id: order.investmentId }}
                      className="t-btn t-btn-primary px-2 py-0.5 text-t9"
                    >
                      RETRY
                    </Link>
                  )
                ) : null
              }
            >
              <div className="mt-2 text-t9 text-muted">
                Updated:{' '}
                <span className="font-mono tabular-nums">
                  {relativeOrderUpdatedAt}
                </span>
              </div>
              {order.status === 'SUCCESS' &&
              enableSuccessCountdownRedirect &&
              redirectSecondsLeft !== null ? (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-t9 text-muted">
                  <span>
                    Redirecting to investment in{' '}
                    <span className="font-mono tabular-nums">
                      {redirectSecondsLeft}
                    </span>
                    s.
                  </span>
                  <Link
                    to="/portfolio/investments/$id"
                    params={{ id: order.investmentId }}
                    className="t-link font-mono tabular-nums"
                  >
                    GO NOW
                  </Link>
                </div>
              ) : null}
              {order.status === 'SUCCESS' &&
              isCloseOrder &&
              linkedInvestmentId ? (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-t9 text-muted">
                  <span>Close completed.</span>
                  <Link
                    to="/portfolio/investments/$id"
                    params={{ id: linkedInvestmentId }}
                    className="t-link font-mono tabular-nums"
                  >
                    VIEW INVESTMENT
                  </Link>
                </div>
              ) : null}
              {order.status === 'SUCCESS' &&
              isRebalanceOrder &&
              linkedInvestmentId ? (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-t9 text-muted">
                  <span>Rebalance completed.</span>
                  <Link
                    to="/portfolio/investments/$id"
                    params={{ id: linkedInvestmentId }}
                    className="t-link font-mono tabular-nums"
                  >
                    VIEW INVESTMENT
                  </Link>
                </div>
              ) : null}
            </StatusTracker>

            <section className="t-panel">
              <h2 className="t-panel-title">LEGS</h2>
              <ul className="mt-4 space-y-2 text-t10">
                {order.swapLegs.map((leg, idx) => {
                  const quoteLeg = order.quote.legs.at(idx)
                  const label = isRebalanceOrder
                    ? `${quoteLeg?.originToken?.symbol ?? quoteLeg?.originAssetId ?? leg.fundingTokenId ?? order.quote.fundingTokenId} -> ${quoteLeg?.token?.symbol ?? quoteLeg?.assetId ?? leg.destinationAssetId}`
                    : (quoteLeg?.token?.symbol ??
                      quoteLeg?.assetId ??
                      leg.destinationAssetId)
                  return (
                    <li
                      key={`${leg.depositAddress}:${idx}`}
                      className="flex items-start justify-between gap-4"
                    >
                      <span className="min-w-0 truncate">{label}</span>
                      <span className="font-mono tabular-nums">
                        {(isCloseOrder || isRebalanceOrder) &&
                        (leg.executedOutAmountFormatted ??
                          leg.quotedOutAmountFormatted) ? (
                          <>
                            <TokenAmount value={leg.amountInFormatted} /> -&gt;{' '}
                            <TokenAmount
                              value={
                                leg.executedOutAmountFormatted ??
                                leg.quotedOutAmountFormatted ??
                                ''
                              }
                            />
                          </>
                        ) : (
                          <TokenAmount value={leg.amountInFormatted} />
                        )}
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
                  <Identifier value={order.id} className="tabular-nums" />
                </div>
                <div className="flex items-start justify-between gap-4">
                  <span className="font-bold">Type</span>
                  <span className="font-mono tabular-nums">
                    {orderTypeLabel}
                  </span>
                </div>
                {(isCloseOrder || isRebalanceOrder) && linkedInvestmentId ? (
                  <div className="flex items-start justify-between gap-4">
                    <span className="font-bold">Linked investment</span>
                    <Link
                      to="/portfolio/investments/$id"
                      params={{ id: linkedInvestmentId }}
                      className="t-link font-mono tabular-nums"
                    >
                      <Identifier
                        value={linkedInvestmentId}
                        className="tabular-nums"
                      />
                    </Link>
                  </div>
                ) : null}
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
                    const label = isRebalanceOrder
                      ? `${quoteLeg?.originToken?.symbol ?? quoteLeg?.originAssetId ?? leg.fundingTokenId ?? order.quote.fundingTokenId} -> ${quoteLeg?.token?.symbol ?? quoteLeg?.assetId ?? leg.destinationAssetId}`
                      : (quoteLeg?.token?.symbol ??
                        quoteLeg?.assetId ??
                        leg.destinationAssetId)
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
                            <span className="font-bold">Settlement</span>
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
                              <Identifier
                                value={leg.correlationId}
                                className="tabular-nums"
                              />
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
                                      <Identifier
                                        value={tx.hash}
                                        className="tabular-nums"
                                      />
                                    </a>
                                  ) : (
                                    <span
                                      key={tx.hash}
                                      className="font-mono tabular-nums"
                                    >
                                      <Identifier
                                        value={tx.hash}
                                        className="tabular-nums"
                                      />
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
                                      <Identifier
                                        value={tx.hash}
                                        className="tabular-nums"
                                      />
                                    </a>
                                  ) : (
                                    <span
                                      key={tx.hash}
                                      className="font-mono tabular-nums"
                                    >
                                      <Identifier
                                        value={tx.hash}
                                        className="tabular-nums"
                                      />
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
