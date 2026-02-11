import { useQuery } from '@tanstack/react-query'

import { BasketCard } from './BasketCard'

import { useTRPC } from '@/client/integrations/trpc/react'

export function BasketsPage() {
  const trpc = useTRPC()
  const basketsQuery = useQuery(
    trpc.baskets.listByOwner.queryOptions({ ownerAccountId: 'system' }),
  )

  return (
    <main className="mt-4">
      <h1 className="text-t12 font-bold">Buckets</h1>
      <p className="mt-1 text-t11 text-muted">System templates only.</p>

      {basketsQuery.isLoading ? (
        <div className="mt-4 text-t11">Loading…</div>
      ) : basketsQuery.error ? (
        <div className="mt-4 t-panel text-t11 text-red-700">
          {basketsQuery.error.message}
        </div>
      ) : basketsQuery.data?.length ? (
        <div className="mt-4 grid grid-cols-1 gap-3">
          {basketsQuery.data.map((basket) => (
            <BasketCard key={basket.id} basket={basket} />
          ))}
        </div>
      ) : (
        <div className="mt-4 t-panel text-t11 text-muted">No buckets yet.</div>
      )}
    </main>
  )
}
