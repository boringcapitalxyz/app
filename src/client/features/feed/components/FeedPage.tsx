import { Tab, TabGroup, TabList, TabPanel, TabPanels } from '@headlessui/react'
import { Link } from '@tanstack/react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'

import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { deriveIntentsUserId } from '@/client/integrations/wallet/shared/intentsUserId'
import { Address } from '@/client/ui/components/Address'
import { getChainIconSrcFromSlug } from '@/client/ui/lib/chainDisplay'
import {
  formatSignedPnlPctFromReturn,
  pnlToneClass,
} from '@/client/ui/lib/pnlDisplay'
import {
  parseRelativeTimeMs,
  useRelativeNow,
} from '@/client/ui/lib/relativeTime'

function formatPitchAmount(rawAmount: string): string {
  const value = Number(rawAmount)
  if (!Number.isFinite(value)) return rawAmount

  const maxFractionDigits = Math.abs(value) >= 1 ? 4 : 6
  return value.toLocaleString(undefined, {
    maximumFractionDigits: maxFractionDigits,
  })
}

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

type TokenSymbolDetail = {
  symbol: string
  icon?: string
}

function renderTokenSymbolDetail(
  legs: Array<TokenSymbolDetail>,
  keyPrefix: string,
): ReactNode | null {
  const normalized = legs
    .map((leg) => ({
      symbol: leg.symbol.trim(),
      icon: leg.icon?.trim() || undefined,
    }))
    .filter((leg) => leg.symbol.length > 0)

  if (!normalized.length) return null

  return (
    <span className="inline-flex items-center gap-1">
      {normalized.map((leg, idx) => (
        <span
          key={`${keyPrefix}:${leg.symbol}:${idx}`}
          className="inline-flex items-center gap-1"
        >
          {leg.icon ? (
            <img
              src={leg.icon}
              alt={`${leg.symbol} token`}
              className="h-4 w-4 shrink-0 object-contain"
            />
          ) : null}
          <span>{leg.symbol}</span>
          {idx < normalized.length - 1 ? (
            <span className="text-muted">/</span>
          ) : null}
        </span>
      ))}
    </span>
  )
}

function getFeedChainIconSrc(chainType: string): string | null {
  if (chainType === 'near') return getChainIconSrcFromSlug('near')
  if (chainType === 'solana') return getChainIconSrcFromSlug('sol')
  if (chainType === 'evm') return getChainIconSrcFromSlug('eth')
  return null
}

const FEED_MODES = [
  { key: 'global', label: 'GLOBAL' },
  { key: 'mine', label: 'MY FEED' },
] as const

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
    refetchInterval: 5_000,
  })
  const feedRows = feedQuery.data ?? []
  const isInitialFeedLoad = feedQuery.isPending && feedRows.length === 0

  const toggleOrderDetail = () => {
    setIsOrderDetailVisible((prev) => !prev)
  }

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

      {isMineMode && !intentsAccountId ? (
        <div className="mt-4 t-panel text-t10 text-muted">
          Connect your wallet to view your feed.
        </div>
      ) : isInitialFeedLoad ? (
        <div className="mt-4 text-t10">Loading…</div>
      ) : feedQuery.error && feedRows.length === 0 ? (
        <div className="mt-4 t-panel text-red-700">
          {feedQuery.error.message}
        </div>
      ) : !feedRows.length ? (
        <div className="mt-4 t-panel text-t10 text-muted">
          No recent activity yet.
        </div>
      ) : (
        <section className="mt-4 t-panel">
          {feedQuery.isFetching ? (
            <div className="mb-2 text-t9 text-muted">Updating…</div>
          ) : null}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-t10">
              <thead>
                <tr className="border-b border-ink">
                  <th className="py-1 pr-4">TIME</th>
                  <th className="py-1 pr-4">
                    <span className="inline-flex items-center gap-1.5">
                      <span>ORDER</span>
                      <button
                        type="button"
                        className="inline-flex h-5 w-5 items-center justify-center p-0 text-muted hover:text-ink focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ink"
                        onClick={toggleOrderDetail}
                        aria-label="Toggle order detail"
                        title={
                          isOrderDetailVisible
                            ? 'Hide order detail'
                            : 'Show order detail'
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
                  </th>
                  <th className="py-1 pr-4 text-right">PNL</th>
                  <th className="py-1 pr-4">WALLET</th>
                  <th className="py-1 pr-0 text-right">ACTION</th>
                </tr>
              </thead>
              <tbody>
                {feedRows.map((item) => {
                  const orderAmountValue = formatPitchAmount(
                    item.orderSpendAmount,
                  )
                  const orderAmountSymbol =
                    item.orderFundingTokenSymbol.trim() ||
                    item.orderFundingTokenId
                  const orderAmountIcon =
                    item.orderFundingTokenIcon?.trim() || undefined
                  const compositionLabel =
                    (item.orderKind === 'EXIT'
                      ? renderTokenSymbolDetail(
                          item.orderSoldLegs.map((leg) => ({
                            symbol: leg.symbol,
                            icon: leg.icon,
                          })),
                          `${item.id}:sold`,
                        )
                      : renderTokenSymbolDetail(
                          item.bucketCompositionLegs.map((leg) => ({
                            symbol: leg.symbol,
                            icon: leg.icon,
                          })),
                          `${item.id}:bucket`,
                        )) ?? item.bucketName
                  const bucketDisplayLabel = isOrderDetailVisible
                    ? compositionLabel
                    : item.bucketName
                  const actorChainIconSrc = getFeedChainIconSrc(
                    item.actorChainType,
                  )
                  const pnlLabel = item.performance
                    ? formatSignedPnlPctFromReturn(item.performance.returnPct)
                    : '—'
                  const pnlClass = item.performance
                    ? pnlToneClass(item.performance.returnPct, {
                        epsilon: 0.0005,
                        neutral: 'text-muted',
                      })
                    : 'text-muted'

                  return (
                    <tr key={item.id} className="border-b border-ink/20">
                      <td className="whitespace-nowrap py-1 pr-4 tabular-nums">
                        {formatRelativeAgeShort(item.createdAt, nowMs)}
                      </td>
                      <td className="max-w-[360px] py-1 pr-4">
                        <span className="inline-flex min-w-0 items-center gap-1 leading-none">
                          <span className="inline-flex min-w-0 items-center gap-1 font-bold">
                            {bucketDisplayLabel}
                          </span>
                          <span className="shrink-0 text-muted">-&gt;</span>
                          <span className="inline-flex shrink-0 items-center gap-1 tabular-nums">
                            <span>{orderAmountValue}</span>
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
                        </span>
                      </td>
                      <td
                        className={[
                          'whitespace-nowrap py-1 pr-4 text-right tabular-nums',
                          pnlClass,
                        ].join(' ')}
                      >
                        {pnlLabel}
                      </td>
                      <td className="max-w-[260px] py-1 pr-4">
                        <span className="inline-flex min-w-0 items-center gap-1">
                          {actorChainIconSrc ? (
                            <img
                              src={actorChainIconSrc}
                              alt={`${item.actorChainType.toUpperCase()} chain`}
                              className="h-3.5 w-3.5 shrink-0 object-contain"
                            />
                          ) : null}
                          <Address address={item.actorAddress} />
                        </span>
                      </td>
                      <td className="whitespace-nowrap py-1 pr-0 text-right">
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
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  )
}
