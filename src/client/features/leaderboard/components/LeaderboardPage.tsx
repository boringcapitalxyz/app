import { Tab, TabGroup, TabList, TabPanel, TabPanels } from '@headlessui/react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { createColumnHelper } from '@tanstack/react-table'
import { Link } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'

import type {
  Bucket,
  LeaderboardMode,
  LeaderboardRow,
  LeaderboardWalletRow,
} from '@/shared/domain/types'
import type { TokenSymbolDetail } from '@/client/ui/components/TableCells'
import { useTRPC } from '@/client/integrations/trpc/react'
import { AppErrorPanel } from '@/client/ui/components/AppErrorPanel'
import { InlineLoadingIndicator } from '@/client/ui/components/InlineLoadingIndicator'
import { BucketCell, WalletCell } from '@/client/ui/components/TableCells'
import { TerminalTable } from '@/client/ui/components/TerminalTable'
import {
  formatSignedPnlPctFromPercent,
  formatSignedPnlUsd,
  pnlToneClass,
} from '@/client/ui/lib/pnlDisplay'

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

type LeaderboardTabKey = LeaderboardMode | 'WALLET'

const TAB_ITEMS: Array<{ key: LeaderboardTabKey; label: string }> = [
  { key: 'ALL', label: 'ALL' },
  { key: 'REALISED', label: 'REALISED' },
  { key: 'VALUE', label: 'VALUE' },
  { key: 'PAPER', label: 'PAPER' },
  { key: 'WALLET', label: 'WALLET' },
]

const LEADERBOARD_LIMIT = 100
const leaderboardColumnHelper = createColumnHelper<LeaderboardRow>()
const leaderboardWalletColumnHelper = createColumnHelper<LeaderboardWalletRow>()

export function LeaderboardPage() {
  const trpc = useTRPC()
  const [tab, setTab] = useState<LeaderboardTabKey>('ALL')
  const [isBucketDetailVisible, setIsBucketDetailVisible] = useState(false)
  const isWalletTab = tab === 'WALLET'
  const mode: LeaderboardMode = isWalletTab ? 'ALL' : tab

  const selectedModeIndex = TAB_ITEMS.findIndex((item) => item.key === tab)
  const investmentsQuery = useQuery({
    ...trpc.leaderboard.list.queryOptions({
      mode,
      limit: LEADERBOARD_LIMIT,
    }),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
    enabled: !isWalletTab,
  })
  const walletsQuery = useQuery({
    ...trpc.leaderboard.listWallets.queryOptions({
      limit: LEADERBOARD_LIMIT,
    }),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
    enabled: isWalletTab,
  })
  const bucketsQuery = useQuery({
    ...trpc.buckets.list.queryOptions(),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
    enabled: !isWalletTab,
  })

  const investmentRows = investmentsQuery.data ?? []
  const walletRows = walletsQuery.data ?? []
  const activeQuery = isWalletTab ? walletsQuery : investmentsQuery
  const activeRows = isWalletTab ? walletRows : investmentRows
  const isInitialLoad = activeQuery.isPending && activeRows.length === 0

  const bucketCompositionById = useMemo(
    () => getBucketCompositionById(bucketsQuery.data ?? []),
    [bucketsQuery.data],
  )

  const investmentColumns = useMemo<
    Array<ColumnDef<LeaderboardRow, unknown>>
  >(() => {
    const out: Array<ColumnDef<LeaderboardRow, unknown>> = [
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

          return (
            <BucketCell
              bucketId={row.original.bucketId}
              label={row.original.bucketName}
              tokenDetails={bucketDetailLegs}
              showTokenDetails={isBucketDetailVisible}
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
    ]

    if (mode === 'VALUE') {
      out.push(
        leaderboardColumnHelper.display({
          id: 'valueUsd',
          header: 'VALUE (USD)',
          meta: {
            headerClassName: 'py-1 pr-4',
            cellClassName: 'py-1 pr-4 tabular-nums',
          },
          cell: ({ row }) => `$${row.original.valueUsd}`,
        }),
      )
    }

    out.push(
      leaderboardColumnHelper.display({
        id: 'pnlUsd',
        header: 'PnL (USD)',
        meta: {
          headerClassName: 'py-1 pr-4',
          cellClassName: 'py-1 pr-4 tabular-nums',
        },
        cell: ({ row }) => (
          <span className={pnlToneClass(row.original.pnlUsd)}>
            {formatSignedPnlUsd(row.original.pnlUsd, '0')}
          </span>
        ),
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
    )

    return out
  }, [bucketCompositionById, isBucketDetailVisible, mode])

  const walletColumns = useMemo<
    Array<ColumnDef<LeaderboardWalletRow, unknown>>
  >(
    () => [
      leaderboardWalletColumnHelper.display({
        id: 'rank',
        header: '#',
        meta: {
          headerClassName: 'py-1 pr-4',
          cellClassName: 'py-1 pr-4 tabular-nums',
        },
        cell: ({ row }) => row.index + 1,
      }),
      leaderboardWalletColumnHelper.display({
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
      leaderboardWalletColumnHelper.display({
        id: 'investedUsd',
        header: 'INVESTED (USD)',
        meta: {
          headerClassName: 'py-1 pr-4',
          cellClassName: 'py-1 pr-4 tabular-nums',
        },
        cell: ({ row }) => `$${row.original.investedUsd}`,
      }),
      leaderboardWalletColumnHelper.display({
        id: 'valueUsd',
        header: 'VALUE (USD)',
        meta: {
          headerClassName: 'py-1 pr-4',
          cellClassName: 'py-1 pr-4 tabular-nums',
        },
        cell: ({ row }) => `$${row.original.valueUsd}`,
      }),
      leaderboardWalletColumnHelper.display({
        id: 'pnlUsd',
        header: 'PnL (USD)',
        meta: {
          headerClassName: 'py-1 pr-4',
          cellClassName: 'py-1 pr-4 tabular-nums',
        },
        cell: ({ row }) => (
          <span className={pnlToneClass(row.original.pnlUsd)}>
            {formatSignedPnlUsd(row.original.pnlUsd, '0')}
          </span>
        ),
      }),
      leaderboardWalletColumnHelper.display({
        id: 'pnlPct',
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
      leaderboardWalletColumnHelper.display({
        id: 'investments',
        header: 'INVESTMENTS',
        meta: {
          headerClassName: 'py-1 pr-0 text-right',
          cellClassName: 'py-1 pr-0 text-right tabular-nums',
        },
        cell: ({ row }) => row.original.investmentCount,
      }),
    ],
    [],
  )

  return (
    <main className="t-page">
      <div className="flex justify-between items-center">
        <TabGroup
          selectedIndex={selectedModeIndex >= 0 ? selectedModeIndex : 0}
          onChange={(idx) => {
            const next = TAB_ITEMS.at(idx)?.key
            if (next) setTab(next)
          }}
        >
          <TabList className="t-segment mt-4">
            {TAB_ITEMS.map((item, idx) => (
              <Tab
                key={item.key}
                className={({ selected }) =>
                  [
                    't-segment-item text-t10',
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

        <InlineLoadingIndicator isLoading={activeQuery.isFetching} />
      </div>

      {isInitialLoad ? (
        <div className="mt-4 text-t10">Loading…</div>
      ) : activeQuery.error && activeRows.length === 0 ? (
        <AppErrorPanel error={activeQuery.error} className="mt-4" />
      ) : !activeRows.length ? (
        <div className="mt-4 t-panel text-t10 text-muted">
          No leaderboard entries yet.
        </div>
      ) : (
        <section className="mt-4 t-panel">
          {isWalletTab ? (
            <TerminalTable
              data={walletRows}
              columns={walletColumns}
              getRowId={(row) => row.intentsAccountId}
            />
          ) : (
            <TerminalTable
              data={investmentRows}
              columns={investmentColumns}
              getRowId={(row) => row.investmentId}
            />
          )}
        </section>
      )}
    </main>
  )
}
