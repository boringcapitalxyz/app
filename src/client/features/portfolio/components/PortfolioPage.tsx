import { useCallback, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'

import { useInvestmentCloseFlow } from '../hooks/useInvestmentCloseFlow'
import { CloseInvestmentDialog } from './CloseInvestmentDialog'
import { IntentsBalancesSection } from './IntentsBalancesSection'
import { PnLDashboard } from './PnLDashboard'

import type { Bucket, InvestmentRow } from '@/shared/domain/types'
import type { TokenSymbolDetail } from '@/client/ui/components/TableCells'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useAccount } from '@/client/integrations/wallet'
import { AppErrorPanel } from '@/client/ui/components/AppErrorPanel'
import { InlineLoadingIndicator } from '@/client/ui/components/InlineLoadingIndicator'
import { presentAppError } from '@/client/ui/state/errorPresenter'
import { formatShortId, formatUtcYMD } from '@/shared/format'
import { DAY_MS } from '@/shared/time'

function sanitizeCsvCell(value: string): string {
  const needsQuote = /[,"\n\r]/.test(value)
  if (!needsQuote) return value
  return `"${value.replaceAll('"', '""')}"`
}

function sanitizeFilenamePart(value: string): string {
  return value.replaceAll(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 80)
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

export function PortfolioPage() {
  const trpc = useTRPC()
  const account = useAccount()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [exitInvestment, setExitInvestment] = useState<InvestmentRow | null>(
    null,
  )
  const [exportErrorMessage, setExportErrorMessage] = useState<string | null>(
    null,
  )

  const exitDetailsQuery = useQuery({
    ...trpc.portfolio.getInvestmentPage.queryOptions({
      investmentId: exitInvestment?.investmentId ?? 'missing',
    }),
    enabled: Boolean(exitInvestment?.investmentId),
  })
  const closeFlow = useInvestmentCloseFlow({
    investment: exitInvestment,
    detailsQuery: exitDetailsQuery,
    onRequestClose: () => setExitInvestment(null),
    onCloseOpenSuccess: async ({ intentsAccountId }) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: trpc.portfolio.listInvestments.queryKey({
            intentsAccountId,
            limit: 25,
          }),
        }),
        queryClient.invalidateQueries({
          queryKey: trpc.portfolio.getSnapshot.queryKey({
            intentsAccountId,
          }),
        }),
      ])
    },
    onExecutionSuccess: async ({ investmentId, intentsAccountId }) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: trpc.portfolio.listInvestments.queryKey({
            intentsAccountId,
            limit: 25,
          }),
        }),
        queryClient.invalidateQueries({
          queryKey: trpc.portfolio.getSnapshot.queryKey({
            intentsAccountId,
          }),
        }),
        queryClient.invalidateQueries({
          queryKey: trpc.portfolio.getInvestmentPage.queryKey({
            investmentId,
          }),
        }),
      ])

      void navigate({
        to: '/portfolio/investments/$id',
        params: { id: investmentId },
      })
    },
  })
  const intents = closeFlow.intents

  const investmentsQuery = useQuery({
    ...trpc.portfolio.listInvestments.queryOptions({
      intentsAccountId: intents.intentsAccountId ?? 'missing',
      limit: 25,
    }),
    enabled: Boolean(intents.intentsAccountId),
    refetchInterval: 60_000,
  })
  const bucketsQuery = useQuery(trpc.buckets.list.queryOptions())
  const bucketCompositionById = useMemo(
    () => getBucketCompositionById(bucketsQuery.data ?? []),
    [bucketsQuery.data],
  )

  const benchmarkQueryInput = useMemo(() => {
    const rows = (investmentsQuery.data ?? []).filter(
      (row) => row.status === 'RUNNING' || row.status === 'CLOSED',
    )

    if (rows.length === 0) {
      return { days: 365, interval: 'day' as const }
    }

    const nowMs = Date.now()
    let startMs = Number.POSITIVE_INFINITY
    let endMs = Number.NEGATIVE_INFINITY

    for (const row of rows) {
      const openedAtMs = (row.openAt ?? row.createdAt).getTime()
      const closedAtMs = (row.closeAt ?? new Date(nowMs)).getTime()
      if (!Number.isFinite(openedAtMs) || !Number.isFinite(closedAtMs)) {
        continue
      }

      if (openedAtMs < startMs) startMs = openedAtMs
      if (closedAtMs > endMs) endMs = closedAtMs
    }

    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
      return { days: 365, interval: 'day' as const }
    }

    const spanMs = Math.max(0, endMs - startMs)
    const days = Math.max(1, Math.min(365, Math.ceil(spanMs / DAY_MS) + 1))
    const interval = days < 90 ? 'hour' : 'day'
    return { days, interval } as const
  }, [investmentsQuery.data])

  const benchmarksQuery = useQuery({
    ...trpc.portfolio.getBenchmarks.queryOptions(benchmarkQueryInput),
    refetchInterval: 60_000,
  })

  const snapshotQuery = useQuery({
    ...trpc.portfolio.getSnapshot.queryOptions({
      intentsAccountId: intents.intentsAccountId ?? 'missing',
    }),
    enabled: Boolean(intents.intentsAccountId),
    refetchInterval: 60_000,
  })

  const hasIntentsAccount = Boolean(intents.intentsAccountId)
  const isInitialDashboardLoad =
    benchmarksQuery.isPending ||
    (hasIntentsAccount && investmentsQuery.isPending) ||
    (hasIntentsAccount && snapshotQuery.isPending)
  const isDashboardUpdating =
    benchmarksQuery.isFetching ||
    investmentsQuery.isFetching ||
    snapshotQuery.isFetching
  const error =
    benchmarksQuery.error ||
    (!investmentsQuery.data ? investmentsQuery.error : null) ||
    (!snapshotQuery.data ? snapshotQuery.error : null)

  const onExportHistoryCsv = useCallback(() => {
    if (!intents.intentsAccountId) return

    setExportErrorMessage(null)

    try {
      const investments = investmentsQuery.data ?? []
      const lines = [
        'BUCKET,BOUGHT,STATUS,INVESTED (USD),VALUE (USD),PnL (USD),PnL %,ORDER',
      ]

      for (const row of investments) {
        lines.push(
          [
            sanitizeCsvCell(row.bucketName),
            sanitizeCsvCell(formatUtcYMD(row.createdAt)),
            sanitizeCsvCell(row.status),
            sanitizeCsvCell(`$${row.investedUsd}`),
            sanitizeCsvCell(`$${row.valueUsd}`),
            sanitizeCsvCell(`$${row.pnlUsd}`),
            sanitizeCsvCell(`${row.pnlPct}%`),
            sanitizeCsvCell(formatShortId(row.investmentId)),
          ].join(','),
        )
      }

      const today = new Date().toISOString().slice(0, 10)
      const filename = `bucket_investments_${sanitizeFilenamePart(
        intents.intentsAccountId,
      )}_${today}.csv`
      const csv = `${lines.join('\n')}\n`

      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      a.style.display = 'none'
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      setExportErrorMessage(presentAppError(err).message)
    }
  }, [intents.intentsAccountId, investmentsQuery.data])

  return (
    <main className="t-page space-y-6">
      <IntentsBalancesSection intents={intents} />

      {exportErrorMessage ? (
        <div className="t-panel text-red-700">{exportErrorMessage}</div>
      ) : null}

      {error ? (
        <AppErrorPanel error={error} />
      ) : (
        <PnLDashboard
          benchmarks={benchmarksQuery.data ?? { btc: [], sp500: [], gold: [] }}
          benchmarkInterval={benchmarkQueryInput.interval}
          investments={investmentsQuery.data ?? []}
          bucketCompositionById={bucketCompositionById}
          canManageInvestments={account.canMutate}
          holdings={snapshotQuery.data?.holdings ?? []}
          pnlSummary={snapshotQuery.data?.pnl ?? null}
          asOf={snapshotQuery.data?.asOf ?? null}
          intentsAccountId={intents.intentsAccountId}
          isInitialLoad={isInitialDashboardLoad}
          onExportHistoryCsv={onExportHistoryCsv}
          isExporting={false}
          headerRight={
            <InlineLoadingIndicator
              isLoading={isDashboardUpdating && !isInitialDashboardLoad}
            />
          }
          onCloseInvestment={(investment) => {
            setExitInvestment(investment)
          }}
        />
      )}

      <CloseInvestmentDialog {...closeFlow.dialogProps} />
    </main>
  )
}
