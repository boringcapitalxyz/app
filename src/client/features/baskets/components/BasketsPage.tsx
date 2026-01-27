import { useQuery } from '@tanstack/react-query'

import { BasketCard } from './BasketCard'

import { useTRPC } from '@/client/integrations/trpc/react'

export function BasketsPage() {
  const trpc = useTRPC()
  const basketsQuery = useQuery(trpc.baskets.list.queryOptions())

  return (
    <main className="mt-4">
      {basketsQuery.isLoading ? (
        <div className="mt-4 text-t10">Loading…</div>
      ) : basketsQuery.error ? (
        <div className="mt-4 t-panel text-red-700">
          {basketsQuery.error.message}
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-3">
          {basketsQuery.data?.map((basket) => (
            <BasketCard key={basket.id} basket={basket} />
          ))}
        </div>
      )}
    </main>
  )
}
