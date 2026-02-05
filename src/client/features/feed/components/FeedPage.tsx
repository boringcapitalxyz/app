import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'

import { useNearWallet } from '@/client/integrations/near/wallet'
import { useTRPC } from '@/client/integrations/trpc/react'
import { Address } from '@/client/ui/components/Address'

function fmtReturnPct(pct: number): string {
  const v = pct * 100
  const sign = v > 0 ? '+' : ''
  return `${sign}${v.toFixed(2)}%`
}

function fmtDateTime(d: Date): string {
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function returnClass(pct: number): string {
  if (pct > 0.0005) return 'text-green-700'
  if (pct < -0.0005) return 'text-red-700'
  return 'text-muted'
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
        <div className="mt-4 text-t10">No activity yet.</div>
      ) : (
        <div className="mt-4 space-y-3">
          {feedQuery.data.map((item) => (
            <div key={item.id} className="t-panel">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate text-t11 font-bold">
                    <Link
                      to="/buckets/$id"
                      params={{ id: item.basketId }}
                      className="t-link"
                    >
                      {item.basketName}
                    </Link>
                  </div>
                  <div className="mt-1 text-t9 text-muted">
                    <Address address={item.actorAccountId} /> •{' '}
                    {fmtDateTime(item.createdAt)} • order{' '}
                    {item.orderId.slice(0, 8)}…
                  </div>
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className="t-badge">{item.orderStatus}</span>
                  {item.performance ? (
                    <div
                      className={`font-bold tabular-nums ${returnClass(
                        item.performance.returnPct,
                      )}`}
                      title={`From ${item.performance.startAt.toISOString().slice(0, 10)} to ${item.performance.endAt.toISOString().slice(0, 10)}`}
                    >
                      {fmtReturnPct(item.performance.returnPct)}
                    </div>
                  ) : (
                    <div className="text-t9 text-muted">—</div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </main>
  )
}
