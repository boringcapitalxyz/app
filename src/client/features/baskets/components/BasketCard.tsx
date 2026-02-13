import { Link } from '@tanstack/react-router'
import {
  basketPctToneClass,
  formatBasketPctCell,
  formatBasketUsdCell,
  weightedBasketMetric,
} from './basketCardStats'
import type { Basket } from '@/shared/domain/types'
import { formatBpsAsPctWithSymbol } from '@/shared/format'

export function BasketCard({ basket }: { basket: Basket }) {
  const weighted1hPct = weightedBasketMetric(
    basket.components,
    (component) => component.change1hPct,
  )
  const weighted24hPct = weightedBasketMetric(
    basket.components,
    (component) => component.change24hPct,
  )
  const weighted7dPct = weightedBasketMetric(
    basket.components,
    (component) => component.change7dPct,
  )
  const tableGridClass =
    'mt-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 text-t11 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto_minmax(0,1fr)_auto]'
  const desktopStatCellClass = 'hidden text-right tabular-nums sm:block'

  return (
    <div className="t-panel">
      <div className={tableGridClass}>
        <h2 className="col-start-1 min-w-0 truncate text-t12 font-bold">
          {basket.name}
        </h2>
        <span
          className={`${desktopStatCellClass} sm:col-start-2 text-muted`}
          aria-hidden="true"
        />
        <span
          className={`${desktopStatCellClass} sm:col-start-3 ${basketPctToneClass(
            weighted1hPct,
          )}`}
        >
          {`(1h) ${formatBasketPctCell(weighted1hPct)}`}
        </span>
        <span
          className={`${desktopStatCellClass} sm:col-start-4 ${basketPctToneClass(
            weighted24hPct,
          )}`}
        >
          {`(1d) ${formatBasketPctCell(weighted24hPct)}`}
        </span>
        <span
          className={`${desktopStatCellClass} sm:col-start-5 ${basketPctToneClass(
            weighted7dPct,
          )}`}
        >
          {`(7d) ${formatBasketPctCell(weighted7dPct)}`}
        </span>
        <span className="hidden sm:block sm:col-start-6" aria-hidden="true" />
        <Link
          to="/buckets/$id"
          params={{ id: basket.id }}
          className="col-start-2 ml-auto flex h-7 w-10 items-center justify-center rounded border border-ink bg-transparent p-0 text-ink hover:bg-ink hover:text-paper sm:col-start-7"
          aria-label={`View ${basket.name}`}
        >
          <svg
            className="h-3 w-3"
            viewBox="0 0 16 16"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <path
              d="M5.333 3.333 10.667 8l-5.334 4.667"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.5"
            />
          </svg>
        </Link>

        {basket.components.map((c) => (
          <div key={c.assetId} className="contents">
            <span className="col-start-1 flex min-w-0 items-center gap-2">
              {c.token?.icon ? (
                <img
                  src={c.token.icon}
                  alt=""
                  className="h-4 w-4 shrink-0 object-contain"
                />
              ) : null}
              <span className="truncate">{c.token?.symbol ?? c.assetId}</span>
            </span>
            <span
              className={`${desktopStatCellClass} sm:col-start-2 text-muted`}
            >
              {formatBasketUsdCell(c.priceUsd)}
            </span>
            <span
              className={`${desktopStatCellClass} sm:col-start-3 ${basketPctToneClass(
                c.change1hPct,
              )}`}
            >
              {formatBasketPctCell(c.change1hPct)}
            </span>
            <span
              className={`${desktopStatCellClass} sm:col-start-4 ${basketPctToneClass(
                c.change24hPct,
              )}`}
            >
              {formatBasketPctCell(c.change24hPct)}
            </span>
            <span
              className={`${desktopStatCellClass} sm:col-start-5 ${basketPctToneClass(
                c.change7dPct,
              )}`}
            >
              {formatBasketPctCell(c.change7dPct)}
            </span>
            <span
              className="hidden sm:block sm:col-start-6"
              aria-hidden="true"
            />
            <span className="col-start-2 text-right tabular-nums text-t11 shrink-0 sm:col-start-7">
              {formatBpsAsPctWithSymbol(c.weightBps, 2)}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
