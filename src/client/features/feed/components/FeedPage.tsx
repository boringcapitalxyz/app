import { useMemo } from 'react'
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

const LOW_ACTIVITY_THRESHOLD = 4
const CURATED_BUCKET_LIMIT = 3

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

  const feedItems = feedQuery.data ?? []
  const isFeedSettled = !feedQuery.isLoading && !feedQuery.error
  const isLowActivity = feedItems.length < LOW_ACTIVITY_THRESHOLD

  const basketsQuery = useQuery({
    ...trpc.baskets.list.queryOptions(),
    enabled: isFeedSettled && isLowActivity,
    staleTime: 60_000,
  })

  const curatedBuckets = useMemo(() => {
    const baskets = basketsQuery.data ?? []
    if (!baskets.length) return []

    const activityByBasketId = new Map<string, number>()
    for (const item of feedItems) {
      activityByBasketId.set(
        item.basketId,
        (activityByBasketId.get(item.basketId) ?? 0) + 1,
      )
    }

    return baskets
      .slice()
      .sort((a, b) => {
        const byActivity =
          (activityByBasketId.get(b.id) ?? 0) -
          (activityByBasketId.get(a.id) ?? 0)
        if (byActivity !== 0) return byActivity

        const aTemplateRank = a.riskTag === 'custom' ? 1 : 0
        const bTemplateRank = b.riskTag === 'custom' ? 1 : 0
        if (aTemplateRank !== bTemplateRank)
          return aTemplateRank - bTemplateRank

        return a.name.localeCompare(b.name)
      })
      .slice(0, CURATED_BUCKET_LIMIT)
  }, [basketsQuery.data, feedItems])

  const showPopularBuckets = isFeedSettled && isLowActivity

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

      {showPopularBuckets ? (
        <section className="mt-4">
          <h2 className="text-t10 font-bold uppercase">
            Popular buckets to try
          </h2>
          <p className="mt-1 text-t9 text-muted">
            Activity is quiet right now. Start with these curated templates.
          </p>

          {basketsQuery.isLoading ? (
            <div className="mt-2 t-panel text-t9 text-muted">
              Loading starter buckets...
            </div>
          ) : curatedBuckets.length ? (
            <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-3">
              {curatedBuckets.map((bucket) => (
                <div key={bucket.id} className="t-panel">
                  <div className="text-t10 font-bold">{bucket.name}</div>
                  <p
                    className="mt-1 truncate text-t9 text-muted"
                    title={bucket.description}
                  >
                    {bucket.description}
                  </p>
                  <div className="mt-2 text-t9 text-muted uppercase">
                    Risk {bucket.riskTag}
                  </div>
                  <div className="mt-1 truncate text-t9">
                    {bucket.components
                      .slice(0, 3)
                      .map(
                        (component) =>
                          component.token?.symbol ?? component.assetId,
                      )
                      .join(' / ')}
                  </div>
                  <div className="mt-3">
                    <Link
                      to="/buckets/$id"
                      params={{ id: bucket.id }}
                      className="t-btn t-btn-primary block w-full text-center text-t9"
                    >
                      TRY THIS BUCKET
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-2 t-panel text-t9 text-muted">
              Starter buckets are not available yet. Check back in a moment.
            </div>
          )}
        </section>
      ) : null}

      {feedQuery.isLoading ? (
        <div className="mt-4 text-t10">Loading…</div>
      ) : feedQuery.error ? (
        <div className="mt-4 t-panel text-red-700">
          {feedQuery.error.message}
        </div>
      ) : !feedQuery.data?.length ? (
        <div className="mt-4 t-panel text-t10 text-muted">
          No recent activity yet. Try a bucket above to kick things off.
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
