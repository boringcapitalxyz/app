import { Link } from '@tanstack/react-router'
import type { Basket } from '@/shared/domain/types'

export function BasketCard({ basket }: { basket: Basket }) {
  return (
    <div className="t-panel">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-t11 font-bold">{basket.name}</h2>
          <p className="mt-1 text-t10 text-muted">{basket.description}</p>
        </div>
        <span className="t-badge">
          RISK:{' '}
          <span className="font-bold uppercase tracking-tight">
            {basket.riskTag}
          </span>
        </span>
      </div>

      <div className="mt-3 text-t10">
        <div className="font-bold">Weights</div>
        <ul className="mt-1 space-y-1">
          {basket.components.map((c) => (
            <li key={c.assetId} className="flex items-center justify-between">
              <span className="flex items-center gap-2 truncate">
                {c.token?.icon ? (
                  <img
                    src={c.token.icon}
                    alt=""
                    className="h-4 w-4 rounded-full"
                  />
                ) : null}
                <span className="truncate">{c.token?.symbol ?? c.assetId}</span>
              </span>
              <span className="ml-4 tabular-nums">
                {(c.weightBps / 100).toFixed(2)}%
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-4 flex justify-end">
        <Link
          to="/baskets/$id"
          params={{ id: basket.id }}
          className="t-btn t-btn-primary"
        >
          VIEW
        </Link>
      </div>
    </div>
  )
}
