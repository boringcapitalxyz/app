import { createColumnHelper } from '@tanstack/react-table'
import { Link } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import type { ReactNode } from 'react'

import type { TokenSymbolDetail } from './InvestmentsSection'
import type {
  Benchmarks,
  Holding,
  InvestmentRow,
  PnLSummary,
} from '@/shared/domain/types'
import { BucketCell } from '@/client/ui/components/TableCells'
import { TerminalTable } from '@/client/ui/components/TerminalTable'
import {
  formatSignedPnlPctFromPercent,
  formatSignedPnlUsd,
  pnlToneClass,
} from '@/client/ui/lib/pnlDisplay'
import { formatUsd, formatUtcYMD, parseUsd } from '@/shared/format'
import { computePortfolioBenchmarkComparisons } from '@/shared/pnl/portfolioBenchmarkComparisons'

export type PnLDashboardProps = {
  benchmarks: Benchmarks
  benchmarkInterval?: 'day' | 'hour'
  investments: Array<InvestmentRow>
  bucketCompositionById?: Map<string, Array<TokenSymbolDetail>>
  holdings?: Array<Holding>
  pnlSummary?: PnLSummary | null
  asOf?: Date | string | null
  intentsAccountId?: string | null
  onExitInvestment?: (investment: InvestmentRow) => void
  onExportHistoryCsv?: () => void
  isExporting?: boolean
}

const investmentColumnHelper = createColumnHelper<InvestmentRow>()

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

function SummaryMetric(props: {
  label: string
  value: string
  toneClassName?: string
}) {
  return (
    <div className="border border-ink bg-paper p-2">
      <div className="text-t9 text-muted">{props.label}</div>
      <div
        className={['font-bold tabular-nums', props.toneClassName]
          .filter(Boolean)
          .join(' ')}
      >
        {props.value}
      </div>
    </div>
  )
}

export function PnLDashboard(props: PnLDashboardProps) {
  const hasWalletPosition = Boolean(props.intentsAccountId)
  const [isBucketDetailVisible, setIsBucketDetailVisible] = useState(false)
  const asOfLabel = (() => {
    if (!props.asOf) return null
    const parsed =
      props.asOf instanceof Date ? props.asOf : new Date(props.asOf)
    if (!Number.isFinite(parsed.getTime())) return null
    return parsed.toLocaleTimeString(undefined, {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
  })()

  const valuationRows = props.investments.map((row) => ({
    row,
    costBasisUsd: parseUsd(row.investedUsd),
    valueUsd:
      row.status === 'RUNNING' || row.status === 'CLOSED'
        ? parseUsd(row.valueUsd)
        : 0,
  }))

  const costBasisTotal = valuationRows.reduce(
    (sum, it) => sum + it.costBasisUsd,
    0,
  )
  const valueTotal = valuationRows.reduce((sum, it) => sum + it.valueUsd, 0)
  const pnlTotal = valueTotal - costBasisTotal
  const pnlPctTotal = costBasisTotal > 0 ? (pnlTotal / costBasisTotal) * 100 : 0

  const benchmarkComparisons = computePortfolioBenchmarkComparisons({
    benchmarks: props.benchmarks,
    investments: props.investments,
    interval: props.benchmarkInterval ?? 'day',
  })

  const columns = useMemo<Array<ColumnDef<InvestmentRow, unknown>>>(
    () => [
      investmentColumnHelper.display({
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
            props.bucketCompositionById?.get(row.original.bucketId) ?? []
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
              className="inline-flex min-w-0 items-center gap-1 font-bold"
            />
          )
        },
      }),
      investmentColumnHelper.display({
        id: 'created',
        header: 'CREATED',
        meta: {
          headerClassName: 'py-1 pr-4',
          cellClassName: 'py-1 pr-4 tabular-nums',
        },
        cell: ({ row }) => formatUtcYMD(row.original.createdAt),
      }),
      investmentColumnHelper.display({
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
      investmentColumnHelper.display({
        id: 'investedUsd',
        header: 'COST (USD)',
        meta: {
          headerClassName: 'py-1 pr-4',
          cellClassName: 'py-1 pr-4 tabular-nums',
        },
        cell: ({ row }) => `$${row.original.investedUsd}`,
      }),
      investmentColumnHelper.display({
        id: 'valueUsd',
        header: 'VALUE (USD)',
        meta: {
          headerClassName: 'py-1 pr-4',
          cellClassName: 'py-1 pr-4 tabular-nums',
        },
        cell: ({ row }) => `$${row.original.valueUsd}`,
      }),
      investmentColumnHelper.display({
        id: 'pnlUsd',
        header: 'PnL (USD)',
        meta: {
          headerClassName: 'py-1 pr-4',
          cellClassName: 'py-1 pr-4 tabular-nums',
        },
        cell: ({ row }) => (
          <span className={pnlToneClass(row.original.pnlUsd)}>
            {formatSignedPnlUsd(row.original.pnlUsd)}
          </span>
        ),
      }),
      investmentColumnHelper.display({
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
      investmentColumnHelper.display({
        id: 'action',
        header: 'ACTION',
        meta: {
          headerClassName: 'py-1 pr-0 text-right',
          cellClassName: 'whitespace-nowrap py-1 pr-0 text-right',
        },
        cell: ({ row }) => {
          const investment = row.original
          const isExitDisabled =
            !props.onExitInvestment ||
            (investment.status !== 'RUNNING' && investment.status !== 'OPEN')

          return (
            <span className="inline-flex items-center gap-1">
              <Link
                to="/portfolio/investments/$id"
                params={{ id: investment.investmentId }}
                className="t-btn px-2 py-0.5 text-t9"
              >
                VIEW
              </Link>
              <button
                type="button"
                className="t-btn t-btn-primary px-2 py-0.5 text-t9 disabled:cursor-not-allowed disabled:opacity-50"
                aria-label={`Exit ${investment.bucketName} position`}
                disabled={isExitDisabled}
                onClick={() => props.onExitInvestment?.(investment)}
              >
                EXIT
              </button>
            </span>
          )
        },
      }),
    ],
    [
      isBucketDetailVisible,
      props.bucketCompositionById,
      props.onExitInvestment,
    ],
  )

  return (
    <section className="t-panel">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-t11 font-bold tracking-wide">INVESTMENTS</h2>
          {asOfLabel ? (
            <div className="mt-1 text-t9 text-muted">{`Marks as of ${asOfLabel}`}</div>
          ) : null}
        </div>
        {hasWalletPosition && props.onExportHistoryCsv ? (
          <button
            type="button"
            className="t-btn"
            disabled={props.isExporting}
            onClick={() => props.onExportHistoryCsv?.()}
          >
            {props.isExporting ? 'EXPORTING…' : 'EXPORT CSV'}
          </button>
        ) : null}
      </div>

      {!hasWalletPosition ? (
        <div className="mt-3 text-t10 text-muted">
          Connect your wallet to view portfolio PnL.
        </div>
      ) : (
        <>
          <div className="mt-3 bg-paper p-2">
            <div className="grid grid-cols-1 gap-2 text-t10 sm:grid-cols-2 xl:grid-cols-5">
              <SummaryMetric
                label="Cost Basis"
                value={`$${formatUsd(costBasisTotal)}`}
              />
              <SummaryMetric
                label="Value"
                value={`$${formatUsd(valueTotal)}`}
              />
              <SummaryMetric
                label="PnL"
                value={formatSignedPnlUsd(pnlTotal)}
                toneClassName={pnlToneClass(pnlTotal)}
              />
              <SummaryMetric
                label="PnL %"
                value={formatSignedPnlPctFromPercent(pnlPctTotal)}
                toneClassName={pnlToneClass(pnlPctTotal)}
              />
              <div className="border border-ink bg-paper p-2">
                <div className="text-t9 text-muted">VS Benchmark</div>
                <div className="mt-1 space-y-0.5">
                  {benchmarkComparisons.map((comparison) => (
                    <div
                      key={comparison.id}
                      className="flex items-center justify-between gap-2 tabular-nums"
                    >
                      <span className="text-t9 text-muted">
                        {comparison.label}
                      </span>
                      {comparison.relativePctPoints === null ? (
                        <span className="font-bold tabular-nums">—</span>
                      ) : (
                        <span
                          className={[
                            'font-bold tabular-nums',
                            pnlToneClass(comparison.relativePctPoints),
                          ]
                            .filter(Boolean)
                            .join(' ')}
                        >
                          {formatSignedPnlPctFromPercent(
                            comparison.relativePctPoints,
                          )}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {props.investments.length === 0 ? (
            <div className="mt-3 text-t10 text-muted">No investments yet.</div>
          ) : (
            <div className="mt-3">
              <TerminalTable
                data={props.investments}
                columns={columns}
                getRowId={(row) => row.investmentId}
              />
            </div>
          )}
        </>
      )}
    </section>
  )
}
