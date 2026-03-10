import { Link } from '@tanstack/react-router'
import {
  bucketPctToneClass,
  formatBucketPctCell,
  formatBucketUsdCell,
  weightedBucketMetric,
} from './bucketCardStats'
import type { Bucket } from '@/shared/domain/types'
import { Identifier } from '@/client/ui/components/Identifier'
import { formatBpsAsPctWithSymbol } from '@/shared/format'

export function BucketCard({ bucket }: { bucket: Bucket }) {
  const weighted1hPct = weightedBucketMetric(
    bucket.components,
    (component) => component.change1hPct,
  )
  const weighted24hPct = weightedBucketMetric(
    bucket.components,
    (component) => component.change24hPct,
  )
  const weighted7dPct = weightedBucketMetric(
    bucket.components,
    (component) => component.change7dPct,
  )
  const tableGridClass =
    'mt-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 text-t11 lg:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto_minmax(0,1fr)_auto]'
  const desktopStatCellClass = 'hidden text-right tabular-nums lg:block'

  return (
    <div className="t-panel h-full">
      <div className={tableGridClass}>
        <h2 className="font-slab col-start-1 min-w-0 truncate text-t13 font-medium">
          {bucket.name}
        </h2>
        <span
          className={`${desktopStatCellClass} lg:col-start-2 text-muted`}
          aria-hidden="true"
        />
        <span
          className={`${desktopStatCellClass} lg:col-start-3 ${bucketPctToneClass(
            weighted1hPct,
          )}`}
        >
          {`(1h) ${formatBucketPctCell(weighted1hPct)}`}
        </span>
        <span
          className={`${desktopStatCellClass} lg:col-start-4 ${bucketPctToneClass(
            weighted24hPct,
          )}`}
        >
          {`(1d) ${formatBucketPctCell(weighted24hPct)}`}
        </span>
        <span
          className={`${desktopStatCellClass} lg:col-start-5 ${bucketPctToneClass(
            weighted7dPct,
          )}`}
        >
          {`(7d) ${formatBucketPctCell(weighted7dPct)}`}
        </span>
        <span className="hidden lg:block lg:col-start-6" aria-hidden="true" />
        <Link
          to="/buckets/$id"
          params={{ id: bucket.id }}
          className="col-start-2 ml-auto flex h-7 w-10 items-center justify-center rounded-sm border border-[#c6d6e8] bg-paper p-0 text-ink hover:bg-[#364e71] hover:text-paper lg:col-start-7"
          aria-label={`View ${bucket.name}`}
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

        {bucket.components.map((c) => (
          <div key={c.assetId} className="contents">
            <span className="col-start-1 flex min-w-0 items-center gap-2 overflow-hidden">
              {c.token?.icon ? (
                <img
                  src={c.token.icon}
                  alt=""
                  className="h-4 w-4 shrink-0 object-contain"
                />
              ) : null}
              {c.token?.symbol ? (
                <span className="min-w-0 truncate">{c.token.symbol}</span>
              ) : (
                <Identifier value={c.assetId} className="min-w-0 truncate" />
              )}
            </span>
            <span
              className={`${desktopStatCellClass} lg:col-start-2 text-muted`}
            >
              {formatBucketUsdCell(c.priceUsd)}
            </span>
            <span
              className={`${desktopStatCellClass} lg:col-start-3 ${bucketPctToneClass(
                c.change1hPct,
              )}`}
            >
              {formatBucketPctCell(c.change1hPct)}
            </span>
            <span
              className={`${desktopStatCellClass} lg:col-start-4 ${bucketPctToneClass(
                c.change24hPct,
              )}`}
            >
              {formatBucketPctCell(c.change24hPct)}
            </span>
            <span
              className={`${desktopStatCellClass} lg:col-start-5 ${bucketPctToneClass(
                c.change7dPct,
              )}`}
            >
              {formatBucketPctCell(c.change7dPct)}
            </span>
            <span
              className="hidden lg:block lg:col-start-6"
              aria-hidden="true"
            />
            <span className="col-start-2 min-w-0 max-w-12 truncate text-right tabular-nums text-t11 lg:col-start-7 lg:max-w-none">
              {formatBpsAsPctWithSymbol(c.weightBps, 2)}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
