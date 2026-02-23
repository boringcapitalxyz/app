import { Tab, TabGroup, TabList, TabPanel, TabPanels } from '@headlessui/react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { createColumnHelper } from '@tanstack/react-table'
import { Link } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import type { ReactNode } from 'react'

import type {
  Bucket,
  LeaderboardMode,
  LeaderboardRow,
} from '@/shared/domain/types'
import { useTRPC } from '@/client/integrations/trpc/react'
import { BucketCell, WalletCell } from '@/client/ui/components/TableCells'
import { TerminalTable } from '@/client/ui/components/TerminalTable'
import {
  formatSignedPnlPctFromPercent,
  pnlToneClass,
} from '@/client/ui/lib/pnlDisplay'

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

function getBucketCompositionById(
  buckets: Array<Bucket>,
): Map<string, Array<TokenSymbolDetail>> {
  return new Map(
    buckets.map((bucket) => [
      bucket.id,
      bucket.components.map((component) => ({
        symbol: component.token?.symbol ?? component.assetId,
        icon: component.token?.icon,
      })),
    ]),
  )
}

const TAB_ITEMS: Array<{ key: LeaderboardMode; label: string }> = [
  { key: 'ALL', label: 'ALL' },
  { key: 'REALISED', label: 'REALISED' },
  { key: 'VALUE', label: 'VALUE' },
]

const LEADERBOARD_LIMIT = 100
const leaderboardColumnHelper = createColumnHelper<LeaderboardRow>()

export function LeaderboardPage() {
  const trpc = useTRPC()
  const [mode, setMode] = useState<LeaderboardMode>('ALL')
  const [isBucketDetailVisible, setIsBucketDetailVisible] = useState(false)

  const selectedModeIndex = TAB_ITEMS.findIndex((item) => item.key === mode)
  const query = useQuery({
    ...trpc.leaderboard.list.queryOptions({
      mode,
      limit: LEADERBOARD_LIMIT,
    }),
    placeholderData: keepPreviousData,
  })
  const bucketsQuery = useQuery({
    ...trpc.buckets.list.queryOptions(),
    placeholderData: keepPreviousData,
  })

  const rows = query.data ?? []
  const isInitialLoad = query.isPending && rows.length === 0

  const bucketCompositionById = useMemo(
    () => getBucketCompositionById(bucketsQuery.data ?? []),
    [bucketsQuery.data],
  )

  const columns = useMemo<Array<ColumnDef<LeaderboardRow, unknown>>>(
    () => [
      leaderboardColumnHelper.display({
        id: 'rank',
        header: '#',
        meta: {
          headerClassName: 'py-1 pr-4',
          cellClassName: 'py-1 pr-4 tabular-nums',
        },
        cell: ({ row }) => row.index + 1,
      }),
      leaderboardColumnHelper.display({
        id: 'wallet',
        header: 'WALLET',
        meta: {
          headerClassName: 'py-1 pr-4',
          cellClassName: 'max-w-[200px] py-1 pr-4',
        },
        cell: ({ row }) => (
          <WalletCell
            address={row.original.actorAddress}
            chainType={row.original.actorChainType}
          />
        ),
      }),
      leaderboardColumnHelper.display({
        id: 'bucket',
        header: () => (
          <span className="inline-flex items-center gap-1.5">
            <span>BUCKET</span>
            <button
              type="button"
              className="inline-flex h-5 w-5 items-center justify-center p-0 text-muted hover:text-ink focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ink"
              onClick={() => {
                setIsBucketDetailVisible((prev) => !prev)
              }}
              aria-label="Toggle bucket detail"
              title={
                isBucketDetailVisible
                  ? 'Hide bucket detail'
                  : 'Show bucket detail'
              }
            >
              <span
                aria-hidden="true"
                className={`text-t10 ${
                  isBucketDetailVisible
                    ? 'icon-[lucide--eye-off]'
                    : 'icon-[lucide--eye]'
                }`}
              />
            </button>
          </span>
        ),
        meta: {
          headerClassName: 'py-1 pr-4',
          cellClassName: 'py-1 pr-4',
        },
        cell: ({ row }) => {
          const bucketDetailLegs =
            bucketCompositionById.get(row.original.bucketId) ?? []
          const bucketDetailLabel =
            renderTokenSymbolDetail(
              bucketDetailLegs,
              `${row.original.investmentId}:bucket`,
            ) ?? row.original.bucketName
          const bucketDisplayLabel = isBucketDetailVisible
            ? bucketDetailLabel
            : row.original.bucketName

          return (
            <BucketCell
              bucketId={row.original.bucketId}
              label={bucketDisplayLabel}
              link
              className="inline-flex min-w-0 items-center gap-1 font-bold t-link"
            />
          )
        },
      }),
      leaderboardColumnHelper.display({
        id: 'status',
        header: 'STATUS',
        meta: {
          headerClassName: 'py-1 pr-4',
          cellClassName: 'py-1 pr-4',
        },
        cell: ({ row }) => (
          <span className="t-badge">{row.original.status}</span>
        ),
      }),
      leaderboardColumnHelper.display({
        id: 'deployed',
        header: 'DEPLOYED (USD)',
        meta: {
          headerClassName: 'py-1 pr-4',
          cellClassName: 'py-1 pr-4 tabular-nums',
        },
        cell: ({ row }) => `$${row.original.investedUsd}`,
      }),
      leaderboardColumnHelper.display({
        id: 'value',
        header: 'VALUE (USD)',
        meta: {
          headerClassName: 'py-1 pr-4',
          cellClassName: 'py-1 pr-4 tabular-nums',
        },
        cell: ({ row }) => `$${row.original.valueUsd}`,
      }),
      leaderboardColumnHelper.display({
        id: 'pnl',
        header: 'PnL %',
        meta: {
          headerClassName: 'py-1 pr-4',
          cellClassName: 'py-1 pr-4 tabular-nums',
        },
        cell: ({ row }) => (
          <span className={pnlToneClass(row.original.pnlPct)}>
            {formatSignedPnlPctFromPercent(row.original.pnlPct)}
          </span>
        ),
      }),
      leaderboardColumnHelper.display({
        id: 'action',
        header: 'ACTION',
        meta: {
          headerClassName: 'py-1 pr-0 text-right',
          cellClassName: 'whitespace-nowrap py-1 pr-0 text-right',
        },
        cell: ({ row }) => (
          <span className="inline-flex items-center gap-1">
            <Link
              to="/portfolio/investments/$id"
              params={{ id: row.original.investmentId }}
              className="t-btn px-2 py-0.5 text-t9"
            >
              VIEW
            </Link>
            <Link
              to="/buckets/$id"
              params={{ id: row.original.bucketId }}
              className="t-btn t-btn-primary px-2 py-0.5 text-t9"
            >
              COPY
            </Link>
          </span>
        ),
      }),
    ],
    [bucketCompositionById, isBucketDetailVisible],
  )

  return (
    <main className="mt-4">
      <h1 className="text-t12 font-bold">LEADERBOARD</h1>
      <p className="mt-1 text-t10 text-muted">
        Global rankings across investment performance and deployed value.
      </p>

      <TabGroup
        selectedIndex={selectedModeIndex >= 0 ? selectedModeIndex : 0}
        onChange={(idx) => {
          const next = TAB_ITEMS.at(idx)?.key
          if (next) setMode(next)
        }}
      >
        <TabList className="mt-3 inline-flex border border-ink bg-paper">
          {TAB_ITEMS.map((item, idx) => (
            <Tab
              key={item.key}
              className={({ selected }) =>
                [
                  'px-2 py-0.5 text-t9 font-bold uppercase tracking-wide',
                  'focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ink',
                  idx === TAB_ITEMS.length - 1 ? '' : 'border-r border-ink',
                  selected ? 'bg-ink text-paper' : 'bg-paper text-ink',
                ].join(' ')
              }
            >
              {item.label}
            </Tab>
          ))}
        </TabList>

        <TabPanels className="sr-only">
          {TAB_ITEMS.map((item) => (
            <TabPanel key={item.key}>{item.label}</TabPanel>
          ))}
        </TabPanels>
      </TabGroup>

      {isInitialLoad ? (
        <div className="mt-4 text-t10">Loading…</div>
      ) : query.error && rows.length === 0 ? (
        <div className="mt-4 t-panel text-red-700">{query.error.message}</div>
      ) : !rows.length ? (
        <div className="mt-4 t-panel text-t10 text-muted">
          No leaderboard entries yet.
        </div>
      ) : (
        <section className="mt-4 t-panel">
          {query.isFetching ? (
            <div className="mb-2 text-t9 text-muted">Updating…</div>
          ) : null}
          <TerminalTable
            data={rows}
            columns={columns}
            getRowId={(row) => row.investmentId}
          />
        </section>
      )}
    </main>
  )
}
