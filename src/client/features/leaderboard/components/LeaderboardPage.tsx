import { Tab, TabGroup, TabList, TabPanel, TabPanels } from '@headlessui/react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'

import type { LeaderboardMode } from '@/shared/domain/types'
import { useTRPC } from '@/client/integrations/trpc/react'
import { Address } from '@/client/ui/components/Address'
import { Identifier } from '@/client/ui/components/Identifier'
import {
  formatSignedPnlPctFromPercent,
  pnlToneClass,
} from '@/client/ui/lib/pnlDisplay'

const TAB_ITEMS: Array<{ key: LeaderboardMode; label: string }> = [
  { key: 'ALL', label: 'ALL' },
  { key: 'REALISED', label: 'REALISED' },
  { key: 'VALUE', label: 'VALUE' },
]

const LEADERBOARD_LIMIT = 100

export function LeaderboardPage() {
  const trpc = useTRPC()
  const [mode, setMode] = useState<LeaderboardMode>('ALL')

  const selectedModeIndex = TAB_ITEMS.findIndex((item) => item.key === mode)
  const query = useQuery({
    ...trpc.leaderboard.list.queryOptions({
      mode,
      limit: LEADERBOARD_LIMIT,
    }),
    placeholderData: keepPreviousData,
  })
  const rows = query.data ?? []
  const isInitialLoad = query.isPending && rows.length === 0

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
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-t10">
              <thead>
                <tr className="border-b border-ink">
                  <th className="py-1 pr-4">#</th>
                  <th className="py-1 pr-4">ACCOUNT</th>
                  <th className="py-1 pr-4">BUCKET</th>
                  <th className="py-1 pr-4">STATUS</th>
                  <th className="py-1 pr-4">DEPLOYED (USD)</th>
                  <th className="py-1 pr-4">VALUE (USD)</th>
                  <th className="py-1 pr-4">PnL %</th>
                  <th className="py-1 pr-0">INVESTMENT</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, idx) => (
                  <tr key={row.investmentId} className="border-b border-ink/20">
                    <td className="py-1 pr-4 tabular-nums">{idx + 1}</td>
                    <td className="max-w-[200px] py-1 pr-4">
                      <Address address={row.intentsAccountId} />
                    </td>
                    <td className="py-1 pr-4">
                      <Link
                        to="/buckets/$id"
                        params={{ id: row.bucketId }}
                        className="t-link"
                      >
                        {row.bucketName}
                      </Link>
                    </td>
                    <td className="py-1 pr-4">
                      <span className="t-badge">{row.status}</span>
                    </td>
                    <td className="py-1 pr-4 tabular-nums">
                      ${row.investedUsd}
                    </td>
                    <td className="py-1 pr-4 tabular-nums">${row.valueUsd}</td>
                    <td
                      className={[
                        'py-1 pr-4 tabular-nums',
                        pnlToneClass(row.pnlPct),
                      ].join(' ')}
                    >
                      {formatSignedPnlPctFromPercent(row.pnlPct)}
                    </td>
                    <td className="py-1 pr-0">
                      <Link
                        to="/portfolio/investments/$id"
                        params={{ id: row.investmentId }}
                        className="t-link"
                      >
                        <Identifier value={row.investmentId} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  )
}
