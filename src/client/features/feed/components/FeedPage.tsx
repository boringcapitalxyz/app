import { Tab, TabGroup, TabList, TabPanel, TabPanels } from '@headlessui/react'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'

import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { deriveIntentsUserId } from '@/client/integrations/wallet/shared/intentsUserId'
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

const FEED_MODES = [
  { key: 'global', label: 'GLOBAL' },
  { key: 'mine', label: 'MY FEED' },
] as const

export function FeedPage() {
  const trpc = useTRPC()
  const wallet = useWallet()
  const [mode, setMode] = useState<'global' | 'mine'>('global')

  const intentsAccountId = useMemo(
    () =>
      deriveIntentsUserId({
        chainType: wallet.state.chainType,
        address: wallet.state.address,
      }),
    [wallet.state.address, wallet.state.chainType],
  )

  const isMineMode = mode === 'mine'
  const selectedModeIndex = mode === 'global' ? 0 : 1
  const queryAccountId = isMineMode
    ? (intentsAccountId ?? undefined)
    : undefined
  const isFeedQueryEnabled = isMineMode ? Boolean(intentsAccountId) : true

  const feedQueryOptions = trpc.feed.list.queryOptions({
    accountId: queryAccountId,
    limit: 25,
  })

  const feedQuery = useQuery({
    ...feedQueryOptions,
    enabled: isFeedQueryEnabled,
    refetchInterval: 5_000,
  })

  return (
    <main className="mt-4">
      <h1 className="text-t12 font-bold">FEED</h1>
      <p className="mt-1 text-t10 text-muted">
        Activity + theoretical performance (snapshot at order time).
      </p>

      <TabGroup
        selectedIndex={selectedModeIndex}
        onChange={(idx) => {
          const next = FEED_MODES.at(idx)?.key
          if (next) setMode(next)
        }}
      >
        <TabList className="mt-3 inline-flex border border-ink bg-paper">
          {FEED_MODES.map((item, idx) => (
            <Tab
              key={item.key}
              className={({ selected }) =>
                [
                  'px-2 py-0.5 text-t9 font-bold uppercase tracking-wide',
                  'focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ink',
                  idx === FEED_MODES.length - 1 ? '' : 'border-r border-ink',
                  selected ? 'bg-ink text-paper' : 'bg-paper text-ink',
                ].join(' ')
              }
            >
              {item.label}
            </Tab>
          ))}
        </TabList>

        <TabPanels className="sr-only">
          {FEED_MODES.map((item) => (
            <TabPanel key={item.key}>{item.label}</TabPanel>
          ))}
        </TabPanels>
      </TabGroup>

      <div className="mt-3 t-panel text-t9 text-muted">
        {mode === 'global' ? (
          <>All accounts.</>
        ) : intentsAccountId ? (
          <>
            Showing activity for <Address address={intentsAccountId} />.
          </>
        ) : (
          'Connect and select a supported wallet to filter to your activity.'
        )}{' '}
        Performance is computed from the bucket composition at order time, not
        your current holdings.
      </div>

      {isMineMode && !intentsAccountId ? (
        <div className="mt-4 t-panel text-t10 text-muted">
          Connect your wallet to view your feed.
        </div>
      ) : feedQuery.isLoading ? (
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
