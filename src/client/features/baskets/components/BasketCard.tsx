import { Link } from '@tanstack/react-router'
import type { Basket } from '@/shared/domain/types'
import { formatBpsAsPctWithSymbol } from '@/shared/format'

export function BasketCard({ basket }: { basket: Basket }) {
  return (
    <div className="t-panel">
      <h2 className="text-t12 font-bold">{basket.name}</h2>

      <div className="mt-3 text-t11">
        <div className="font-bold">Weights</div>
        <ul className="mt-1 space-y-1">
          {basket.components.map((c) => (
            <li key={c.assetId} className="flex items-center justify-between">
              <span className="flex items-center gap-2 truncate">
                {c.token?.icon ? (
                  <img
                    src={c.token.icon}
                    alt=""
                    className="h-4 w-4 shrink-0 object-contain"
                  />
                ) : null}
                <span className="truncate">{c.token?.symbol ?? c.assetId}</span>
              </span>
              <span className="ml-4 tabular-nums">
                {formatBpsAsPctWithSymbol(c.weightBps, 2)}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-4 flex justify-end">
        <Link
          to="/buckets/$id"
          params={{ id: basket.id }}
          className="t-btn t-btn-primary"
        >
          VIEW
        </Link>
      </div>
    </div>
  )
}
