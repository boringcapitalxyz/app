import { useQuery } from '@tanstack/react-query'

import { BasketCard } from './BasketCard'
import { CreateBasketDialog } from './CreateBasketDialog'

import { useTRPC } from '@/client/integrations/trpc/react'

export function BasketsPage() {
  const trpc = useTRPC()
  const basketsQuery = useQuery(trpc.baskets.list.queryOptions())

  return (
    <main className="mt-4">
      <div className="flex items-start justify-between gap-3">
        <h1 className="text-t12 font-bold">Baskets</h1>
        <CreateBasketDialog />
      </div>

      {basketsQuery.isLoading ? (
        <div className="mt-4 text-t10">Loading…</div>
      ) : basketsQuery.error ? (
        <div className="mt-4 t-panel text-red-700">
          {basketsQuery.error.message}
        </div>
      ) : basketsQuery.data?.length ? (
        <div className="mt-4 grid grid-cols-1 gap-3">
          {basketsQuery.data.map((basket) => (
            <BasketCard key={basket.id} basket={basket} />
          ))}
        </div>
      ) : (
        <div className="mt-4 t-panel text-t10 text-muted">No baskets yet.</div>
      )}
    </main>
  )
}
