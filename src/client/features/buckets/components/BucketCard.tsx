import { Link } from '@tanstack/react-router'
import {
  bucketPctToneClass,
  formatBucketPctCell,
  formatBucketUsdCell,
  weightedBucketMetric,
} from './bucketCardStats'
import type { Bucket } from '@/shared/domain/types'
import { Identifier } from '@/client/ui/components/Identifier'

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
    'mt-1 grid grid-cols-[minmax(0,1fr)] items-center gap-x-2 gap-y-1 text-t11 lg:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto]'
  const desktopStatCellClass = 'hidden text-right tabular-nums lg:block'

  return (
    <div className="t-panel h-full">
      <div className={tableGridClass}>
        <h2 className="col-start-1 min-w-0 truncate">
          <Link
            to="/buckets/$id"
            params={{ id: bucket.id }}
            className="t-link inline-block max-w-full truncate font-slab text-t13 font-medium"
          >
            {bucket.name}
          </Link>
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
          </div>
        ))}
      </div>
    </div>
  )
}
