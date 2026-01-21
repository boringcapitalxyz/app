import { createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'

import { BasketCard } from '@/client/components/BasketCard'
import { useTRPC } from '@/client/integrations/trpc/react'

export const Route = createFileRoute('/baskets/')({
  component: BasketsPage,
  loader: async ({ context }) => {
    await context.queryClient.prefetchQuery(
      context.trpc.baskets.list.queryOptions(),
    )
  },
})

function BasketsPage() {
  const trpc = useTRPC()
  const basketsQuery = useQuery(trpc.baskets.list.queryOptions())

  return (
    <main className="mt-4">
      <h1 className="text-t12 font-bold">BASKETS</h1>
      <p className="mt-1 text-t10 text-muted">Pick a preconfigured basket.</p>

      {basketsQuery.isLoading ? (
        <div className="mt-4 text-t10">Loading…</div>
      ) : basketsQuery.error ? (
        <div className="mt-4 t-panel text-red-700">
          {(basketsQuery.error as Error).message}
        </div>
      ) : (
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {basketsQuery.data?.map((basket) => (
            <BasketCard key={basket.id} basket={basket} />
          ))}
        </div>
      )}
    </main>
  )
}
