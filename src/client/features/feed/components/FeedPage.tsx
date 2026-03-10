import { Tab, TabGroup, TabList, TabPanel, TabPanels } from '@headlessui/react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { createColumnHelper } from '@tanstack/react-table'
import { Link } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'

import type { FeedItem } from '@/shared/domain/types'
import type { TokenSymbolDetail } from '@/client/ui/components/TableCells'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { deriveIntentsUserId } from '@/client/integrations/wallet/shared/intentsUserId'
import { AppErrorPanel } from '@/client/ui/components/AppErrorPanel'
import { InlineLoadingIndicator } from '@/client/ui/components/InlineLoadingIndicator'
import { BucketCell, WalletCell } from '@/client/ui/components/TableCells'
import { TerminalTable } from '@/client/ui/components/TerminalTable'
import { TokenAmount } from '@/client/ui/components/TokenAmount'
import {
  formatSignedPnlPctFromReturn,
  pnlToneClass,
} from '@/client/ui/lib/pnlDisplay'
import {
  parseRelativeTimeMs,
  useRelativeNow,
} from '@/client/ui/lib/relativeTime'

function formatRelativeAgeShort(value: Date | string, nowMs: number): string {
  const timestampMs = parseRelativeTimeMs(value)
  if (timestampMs === null) return '—'

  const elapsedSeconds = Math.max(0, Math.floor((nowMs - timestampMs) / 1_000))
  if (elapsedSeconds < 60) return `${elapsedSeconds}s`

  const elapsedMinutes = Math.floor(elapsedSeconds / 60)
  if (elapsedMinutes < 60) return `${elapsedMinutes}m`

  const elapsedHours = Math.floor(elapsedMinutes / 60)
  if (elapsedHours < 24) return `${elapsedHours}h`

  const elapsedDays = Math.floor(elapsedHours / 24)
  return `${elapsedDays}d`
}

const FEED_MODES = [
  { key: 'global', label: 'GLOBAL' },
  { key: 'mine', label: 'MY FEED' },
] as const

const feedColumnHelper = createColumnHelper<FeedItem>()

export function FeedPage() {
  const trpc = useTRPC()
  const wallet = useWallet()
  const [mode, setMode] = useState<'global' | 'mine'>('global')
  const [isOrderDetailVisible, setIsOrderDetailVisible] = useState(false)
  const nowMs = useRelativeNow({ intervalMs: 1_000 })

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
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  })
  const feedRows = feedQuery.data ?? []
  const isInitialFeedLoad = feedQuery.isPending && feedRows.length === 0

  const columns = useMemo<Array<ColumnDef<FeedItem, unknown>>>(
    () => [
      feedColumnHelper.display({
        id: 'time',
        header: 'TIME',
        meta: {
          headerClassName: 'py-1 pr-4',
          cellClassName: 'whitespace-nowrap py-1 pr-4 tabular-nums',
        },
        cell: ({ row }) =>
          formatRelativeAgeShort(row.original.createdAt, nowMs),
      }),
      feedColumnHelper.display({
        id: 'bucket',
        header: () => (
          <span className="inline-flex items-center gap-1.5">
            <span>BUCKET</span>
            <button
              type="button"
              className="inline-flex h-5 w-5 items-center justify-center p-0 text-muted hover:text-ink focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ink"
              onClick={() => {
                setIsOrderDetailVisible((prev) => !prev)
              }}
              aria-label="Toggle bucket detail"
              title={
                isOrderDetailVisible
                  ? 'Hide bucket detail'
                  : 'Show bucket detail'
              }
            >
              <span
                aria-hidden="true"
                className={`text-t10 ${
                  isOrderDetailVisible
                    ? 'icon-[lucide--eye-off]'
                    : 'icon-[lucide--eye]'
                }`}
              />
            </button>
          </span>
        ),
        meta: {
          headerClassName: 'py-1 pr-4',
          cellClassName: 'max-w-[360px] py-1 pr-4',
        },
        cell: ({ row }) => {
          const item = row.original
          const isExitOrder = item.orderKind === 'EXIT'
          const isRebalanceOrder = item.orderKind === 'REBALANCE'
          const orderAmountSymbol =
            item.orderFundingTokenSymbol.trim() || item.orderFundingTokenId
          const orderAmountIcon =
            item.orderFundingTokenIcon?.trim() || undefined
          const detailLegs: Array<TokenSymbolDetail> = (
            item.orderKind === 'EXIT'
              ? item.orderSoldLegs
              : item.bucketCompositionLegs
          ).map((leg) => ({
            symbol: leg.symbol,
            icon: leg.icon,
          }))
          const soldDetails: Array<TokenSymbolDetail> = item.orderSoldLegs.map(
            (leg) => ({
              symbol: leg.symbol,
              icon: leg.icon,
            }),
          )
          const boughtDetails: Array<TokenSymbolDetail> =
            item.bucketCompositionLegs.map((leg) => ({
              symbol: leg.symbol,
              icon: leg.icon,
            }))

          return (
            <span className="inline-flex min-w-0 items-center gap-1 leading-none">
              {isRebalanceOrder ? (
                <>
                  <BucketCell
                    bucketId={item.bucketId}
                    label={`${item.bucketName} [SELL]`}
                    tokenDetails={soldDetails}
                    showTokenDetails={isOrderDetailVisible}
                    className="inline-flex min-w-0 items-center gap-1 font-bold"
                  />
                  <span className="shrink-0 text-muted">-&gt;</span>
                  <BucketCell
                    bucketId={item.bucketId}
                    label={`${item.bucketName} [BUY]`}
                    tokenDetails={boughtDetails}
                    showTokenDetails={isOrderDetailVisible}
                    className="inline-flex min-w-0 items-center gap-1 font-bold"
                  />
                </>
              ) : isExitOrder ? (
                <>
                  <BucketCell
                    bucketId={item.bucketId}
                    label={item.bucketName}
                    tokenDetails={detailLegs}
                    showTokenDetails={isOrderDetailVisible}
                    className="inline-flex min-w-0 items-center gap-1 font-bold"
                  />
                  <span className="shrink-0 text-muted">-&gt;</span>
                  <span className="inline-flex shrink-0 items-center gap-1 tabular-nums">
                    <TokenAmount value={item.orderSpendAmount} />
                    {orderAmountIcon ? (
                      <img
                        src={orderAmountIcon}
                        alt={`${orderAmountSymbol} token`}
                        className="h-4 w-4 shrink-0 object-contain"
                      />
                    ) : (
                      <span>{orderAmountSymbol}</span>
                    )}
                  </span>
                </>
              ) : (
                <>
                  <span className="inline-flex shrink-0 items-center gap-1 tabular-nums">
                    <TokenAmount value={item.orderSpendAmount} />
                    {orderAmountIcon ? (
                      <img
                        src={orderAmountIcon}
                        alt={`${orderAmountSymbol} token`}
                        className="h-4 w-4 shrink-0 object-contain"
                      />
                    ) : (
                      <span>{orderAmountSymbol}</span>
                    )}
                  </span>
                  <span className="shrink-0 text-muted">-&gt;</span>
                  <BucketCell
                    bucketId={item.bucketId}
                    label={item.bucketName}
                    tokenDetails={detailLegs}
                    showTokenDetails={isOrderDetailVisible}
                    className="inline-flex min-w-0 items-center gap-1 font-bold"
                  />
                </>
              )}
            </span>
          )
        },
      }),
      feedColumnHelper.display({
        id: 'pnl',
        header: 'PNL',
        meta: {
          headerClassName: 'py-1 pr-4 text-right',
          cellClassName: 'whitespace-nowrap py-1 pr-4 text-right tabular-nums',
        },
        cell: ({ row }) => {
          const performance = row.original.performance
          if (!performance) return <span className="text-muted">—</span>

          return (
            <span
              className={pnlToneClass(performance.returnPct, {
                epsilon: 0.0005,
                neutral: 'text-muted',
              })}
            >
              {formatSignedPnlPctFromReturn(performance.returnPct)}
            </span>
          )
        },
      }),
      feedColumnHelper.display({
        id: 'wallet',
        header: 'WALLET',
        meta: {
          headerClassName: 'py-1 pr-4',
          cellClassName: 'max-w-[260px] py-1 pr-4',
        },
        cell: ({ row }) => (
          <WalletCell
            address={row.original.actorAddress}
            chainType={row.original.actorChainType}
          />
        ),
      }),
      feedColumnHelper.display({
        id: 'action',
        header: 'ACTION',
        meta: {
          headerClassName: 'py-1 pr-0 text-right',
          cellClassName: 'whitespace-nowrap py-1 pr-0 text-right',
        },
        cell: ({ row }) => {
          const item = row.original

          return (
            <span className="inline-flex items-center gap-1">
              <Link
                to="/portfolio/investments/$id"
                params={{ id: item.investmentId }}
                className="t-btn px-2 py-0.5 text-t9"
              >
                VIEW
              </Link>
              <Link
                to="/buckets/$id"
                params={{ id: item.bucketId }}
                className="t-btn t-btn-primary px-2 py-0.5 text-t9"
              >
                COPY
              </Link>
            </span>
          )
        },
      }),
    ],
    [isOrderDetailVisible, nowMs],
  )

  return (
    <main className="t-page">
      <div className="flex justify-between items-center">
        <TabGroup
          selectedIndex={selectedModeIndex}
          onChange={(idx) => {
            const next = FEED_MODES.at(idx)?.key
            if (next) setMode(next)
          }}
        >
          <TabList className="t-segment mt-4">
            {FEED_MODES.map((item, idx) => (
              <Tab
                key={item.key}
                className={({ selected }) =>
                  [
                    't-segment-item text-t10',
                    'focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ink',
                    idx === FEED_MODES.length - 1
                      ? ''
                      : 'border-r border-[#c6d6e8]',
                    selected ? 'bg-[#364e71] text-paper' : 'bg-paper text-ink',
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

        <InlineLoadingIndicator isLoading={feedQuery.isFetching} />
      </div>

      {isMineMode && !intentsAccountId ? (
        <div className="mt-4 t-panel text-t10 text-muted">
          Connect your wallet to view your feed.
        </div>
      ) : isInitialFeedLoad ? (
        <div className="mt-4 text-t10">Loading…</div>
      ) : feedQuery.error && feedRows.length === 0 ? (
        <AppErrorPanel error={feedQuery.error} className="mt-4" />
      ) : !feedRows.length ? (
        <div className="mt-4 t-panel text-t10 text-muted">
          No recent activity yet.
        </div>
      ) : (
        <section className="mt-4 t-panel">
          <TerminalTable
            data={feedRows}
            columns={columns}
            getRowId={(item) => item.id}
          />
        </section>
      )}
    </main>
  )
}
