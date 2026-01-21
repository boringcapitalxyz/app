import type { Basket } from '@/shared/domain/types'

export function BasketDetail({ basket }: { basket: Basket }) {
  return (
    <section className="t-panel">
      <div className="flex flex-col gap-1">
        <h1 className="text-t12 font-bold">{basket.name}</h1>
        <p className="text-t10 text-muted">{basket.description}</p>
        <div className="text-t10">
          <span className="font-bold">Risk:</span>{' '}
          <span className="uppercase">{basket.riskTag}</span>
        </div>
      </div>

      <div className="mt-4">
        <div className="text-t10 font-bold">Constituents</div>
        <ul className="mt-2 space-y-1 text-t10">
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
    </section>
  )
}
