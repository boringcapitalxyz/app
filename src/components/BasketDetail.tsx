import type { Basket } from '@/domain/types'

export function BasketDetail({ basket }: { basket: Basket }) {
  return (
    <section className="border-2 border-black bg-white p-4 shadow-[4px_4px_0_0_rgba(0,0,0,1)]">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-bold">{basket.name}</h1>
        <p className="text-sm opacity-80">{basket.description}</p>
        <div className="text-sm">
          <span className="font-bold">Risk:</span>{' '}
          <span className="uppercase">{basket.riskTag}</span>
        </div>
      </div>

      <div className="mt-4">
        <div className="text-sm font-bold">Constituents</div>
        <ul className="mt-2 space-y-1 text-sm">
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
