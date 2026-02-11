import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'

import { useNearWallet } from '@/client/integrations/near/wallet'
import { useTRPC } from '@/client/integrations/trpc/react'
import { Address } from '@/client/ui/components/Address'
import { signedColorClass } from '@/client/ui/lib/signedColorClass'
import {
  formatLocalDateTimeShort,
  formatReturnPct,
  formatShortId,
  formatUtcYMD,
} from '@/shared/format'

function formatPitchAmount(rawAmount: string): string {
  const value = Number(rawAmount)
  if (!Number.isFinite(value)) return rawAmount

  const maxFractionDigits = Math.abs(value) >= 1 ? 4 : 6
  return value.toLocaleString(undefined, {
    maximumFractionDigits: maxFractionDigits,
  })
}

export function FeedPage() {
  const trpc = useTRPC()
  const near = useNearWallet()

  const feedQueryOptions = trpc.feed.list.queryOptions({
    accountId: near.accountId ?? undefined,
    limit: 25,
  })

  const feedQuery = useQuery({
    ...feedQueryOptions,
    refetchInterval: 5_000,
  })

  return (
    <main className="mt-4">
      <h1 className="text-t12 font-bold">FEED</h1>
      <p className="mt-1 text-t10 text-muted">
        Activity + theoretical performance (snapshot at order time).
      </p>

      <div className="mt-3 t-panel text-t9 text-muted">
        {near.accountId ? (
          <>
            Showing activity for <Address address={near.accountId} />.
          </>
        ) : (
          'Connect your wallet to filter to your activity.'
        )}{' '}
        Performance is computed from the bucket composition at order time, not
        your current holdings.
      </div>

      {feedQuery.isLoading ? (
        <div className="mt-4 text-t10">Loading…</div>
      ) : feedQuery.error ? (
        <div className="mt-4 t-panel text-red-700">
          {feedQuery.error.message}
        </div>
      ) : !feedQuery.data?.length ? (
        <div className="mt-4 t-panel text-t10 text-muted">
          No recent activity yet.
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {feedQuery.data.map((item) => (
            <div key={item.id} className="t-panel">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate text-t11 font-bold">
                    {item.orderKind}{' '}
                    <span className="tabular-nums">
                      {formatPitchAmount(item.orderSpendAmount)}{' '}
                      {item.orderFundingTokenSymbol}
                    </span>{' '}
                    {item.orderKind === 'EXIT' ? 'from' : 'into'}{' '}
                    <Link
                      to="/buckets/$id"
                      params={{ id: item.basketId }}
                      className="t-link"
                    >
                      {item.basketName}
                    </Link>
                  </div>
                  <div className="mt-1 text-t9 text-muted">
                    <Address address={item.actorAccountId} /> |{' '}
                    {formatLocalDateTimeShort(item.createdAt)} | order{' '}
                    {formatShortId(item.orderId)}
                  </div>
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className="t-badge">{item.orderStatus}</span>
                  {item.performance ? (
                    <div
                      className={[
                        'font-bold tabular-nums',
                        signedColorClass(item.performance.returnPct, {
                          epsilon: 0.0005,
                          neutral: 'text-muted',
                        }),
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      title={`From ${formatUtcYMD(item.performance.startAt)} to ${formatUtcYMD(item.performance.endAt)}`}
                    >
                      {formatReturnPct(item.performance.returnPct)}
                    </div>
                  ) : (
                    <div className="text-t9 text-muted">—</div>
                  )}
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Link
                  to="/buckets/$id"
                  params={{ id: item.basketId }}
                  className="t-btn t-btn-primary px-2 py-0.5 text-t9"
                >
                  VIEW BUCKET
                </Link>
                <Link
                  to="/orders/$id"
                  params={{ id: item.orderId }}
                  className="t-btn px-2 py-0.5 text-t9"
                >
                  TRACK ORDER
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </main>
  )
}
