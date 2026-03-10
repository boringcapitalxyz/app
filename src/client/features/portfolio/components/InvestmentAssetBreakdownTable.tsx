import type { InvestmentAssetPerformanceRow } from '../lib/investmentPerformance'
import type { ReactNode } from 'react'

import {
  formatSignedPnlPctFromReturn,
  formatSignedPnlUsd,
  pnlToneClass,
} from '@/client/ui/lib/pnlDisplay'
import { TokenAmount } from '@/client/ui/components/TokenAmount'
import {
  formatBpsAsPctWithSymbol,
  formatNullableUsdWithSymbol,
} from '@/shared/format'

type InvestmentAssetBreakdownTableProps = {
  bucketName: string
  relativeChange: number | null
  assetRows: Array<InvestmentAssetPerformanceRow>
  headerCloseLabel: 'CLOSE' | 'NOW'
  headerRight?: ReactNode
}

const desktopStatCellClass = 'hidden text-right tabular-nums sm:block'
const desktopHeaderCellClass = 'hidden text-right text-t9 text-muted sm:block'

function renderRelativeChange(value: number | null): string {
  return formatSignedPnlPctFromReturn(value)
}

function parseFiniteDecimal(value: string | null | undefined): number | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed.length) return null
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed)) return null
  return parsed
}

export function InvestmentAssetBreakdownTable(
  props: InvestmentAssetBreakdownTableProps,
) {
  return (
    <section className="t-panel">
      <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 gap-y-1 text-t11 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto_auto_auto]">
        <div className="col-start-1 flex min-w-0 items-center gap-2">
          <h1 className="min-w-0 truncate text-t12 font-bold">
            {props.bucketName}
          </h1>
          {props.headerRight}
        </div>

        <div className="contents">
          <span className="col-start-1 mt-2 text-t9 text-muted">Asset</span>
          <span className="col-start-2 mt-2 text-right text-t9 text-muted">
            Amount
          </span>
          <span className={`${desktopHeaderCellClass} sm:col-start-3 mt-2`}>
            Open
          </span>
          <span className={`${desktopHeaderCellClass} sm:col-start-4 mt-2`}>
            {props.headerCloseLabel === 'NOW' ? 'Now' : 'Close'}
          </span>
          <span className={`${desktopHeaderCellClass} sm:col-start-5 mt-2`}>
            Δ
          </span>
          <span className="col-start-3 mt-2 text-right text-t9 text-muted sm:col-start-6">
            %
          </span>
          <span className={`${desktopHeaderCellClass} sm:col-start-7 mt-2`}>
            Weight
          </span>
        </div>

        {props.assetRows.map((asset) => {
          const amount = parseFiniteDecimal(asset.amountDisplay)
          const openValue =
            typeof asset.openPrice === 'number' &&
            Number.isFinite(asset.openPrice) &&
            amount !== null
              ? asset.openPrice * amount
              : null
          const closeValue =
            typeof asset.closePrice === 'number' &&
            Number.isFinite(asset.closePrice) &&
            amount !== null
              ? asset.closePrice * amount
              : null

          return (
            <div key={asset.assetId} className="contents">
              <span className="col-start-1 flex min-w-0 items-center gap-2">
                {asset.icon ? (
                  <img
                    src={asset.icon}
                    alt=""
                    className="h-4 w-4 shrink-0 object-contain"
                  />
                ) : null}
                <span className="truncate">{asset.symbol ?? 'Unknown'}</span>
              </span>
              <span className="col-start-2 text-right tabular-nums text-muted">
                <TokenAmount value={asset.amountDisplay} fallback="-" />
              </span>
              <span
                className={`${desktopStatCellClass} sm:col-start-3 text-muted`}
              >
                {formatNullableUsdWithSymbol(openValue)}
              </span>
              <span
                className={`${desktopStatCellClass} sm:col-start-4 text-muted`}
              >
                {formatNullableUsdWithSymbol(closeValue)}
              </span>
              <span
                className={`${desktopStatCellClass} sm:col-start-5 ${pnlToneClass(asset.absoluteChange)}`}
              >
                {formatSignedPnlUsd(asset.absoluteChange)}
              </span>
              <span
                className={`col-start-3 text-right tabular-nums text-t11 shrink-0 sm:col-start-6 ${pnlToneClass(asset.relativeChange)}`}
              >
                {renderRelativeChange(asset.relativeChange)}
              </span>
              <span
                className={`${desktopStatCellClass} sm:col-start-7 text-muted`}
              >
                {formatBpsAsPctWithSymbol(asset.investmentWeightBps, 2)}
              </span>
            </div>
          )
        })}

        <div className="col-start-1 col-span-3 mt-1 border-t border-ink sm:col-span-7" />

        <div className="contents">
          <span className="col-start-1 mt-1 min-w-0 truncate font-bold">
            {props.bucketName}
          </span>
          <span className="col-start-2 mt-1 text-right tabular-nums text-muted">
            -
          </span>
          <span className="hidden sm:block sm:col-start-3" aria-hidden />
          <span className="hidden sm:block sm:col-start-4" aria-hidden />
          <span className="hidden sm:block sm:col-start-5" aria-hidden />
          <span
            className={`col-start-3 mt-1 text-right tabular-nums text-t11 shrink-0 sm:col-start-6 ${pnlToneClass(props.relativeChange)}`}
          >
            {renderRelativeChange(props.relativeChange)}
          </span>
          <span className={`${desktopStatCellClass} sm:col-start-7 text-muted`}>
            100.00%
          </span>
        </div>
      </div>
    </section>
  )
}
