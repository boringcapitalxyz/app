import { Link } from '@tanstack/react-router'
import type { Basket } from '@/shared/domain/types'
import { formatBpsAsPctWithSymbol } from '@/shared/format'

export function BasketCard({ basket }: { basket: Basket }) {
  return (
    <div className="t-panel">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-t12 font-bold">{basket.name}</h2>
        <Link
          to="/buckets/$id"
          params={{ id: basket.id }}
          className="flex h-7 w-10 items-center justify-center rounded border border-ink bg-transparent text-ink hover:bg-ink hover:text-paper p-0"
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
      </div>

      <div className="mt-3 text-t11">
        <ul className="mt-1 space-y-1">
          {basket.components.map((c) => (
            <li
              key={c.assetId}
              className="grid grid-cols-[1fr_auto] items-center gap-x-2"
            >
              <span className="flex min-w-0 items-center gap-2">
                {c.token?.icon ? (
                  <img
                    src={c.token.icon}
                    alt=""
                    className="h-4 w-4 shrink-0 object-contain"
                  />
                ) : null}
                <span className="truncate">{c.token?.symbol ?? c.assetId}</span>
              </span>
              <span className="tabular-nums text-right text-t11 shrink-0">
                {formatBpsAsPctWithSymbol(c.weightBps, 2)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
