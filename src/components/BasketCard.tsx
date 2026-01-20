import { Link } from '@tanstack/react-router'
import type { Basket } from '@/domain/types'

export function BasketCard({ basket }: { basket: Basket }) {
  return (
    <div className="border-2 border-black bg-white p-4 shadow-[4px_4px_0_0_rgba(0,0,0,1)]">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold">{basket.name}</h2>
          <p className="mt-1 text-sm opacity-80">{basket.description}</p>
        </div>
        <span className="border border-black bg-amber-100 px-2 py-1 text-xs">
          risk:{' '}
          <span className="font-bold uppercase tracking-tight">
            {basket.riskTag}
          </span>
        </span>
      </div>

      <div className="mt-3 text-sm">
        <div className="font-bold">Weights</div>
        <ul className="mt-1 space-y-1">
          {basket.components.map((c) => (
            <li key={c.assetId} className="flex items-center justify-between">
              <span className="truncate">{c.assetId}</span>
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
          className="border-2 border-black bg-amber-200 px-3 py-2 text-sm font-bold shadow-[2px_2px_0_0_rgba(0,0,0,1)] hover:bg-amber-300"
        >
          View
        </Link>
      </div>
    </div>
  )
}
