import { createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'

import { BasketCard } from '@/components/BasketCard'
import { useTRPC } from '@/integrations/trpc/react'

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
    <main className="mx-auto max-w-5xl px-4 py-6">
      <h1 className="text-2xl font-bold">Baskets</h1>
      <p className="mt-1 text-sm opacity-80">Pick a preconfigured basket.</p>

      {basketsQuery.isLoading ? (
        <div className="mt-6 text-sm">Loading…</div>
      ) : basketsQuery.error ? (
        <div className="mt-6 border-2 border-black bg-red-100 p-3 text-sm">
          {(basketsQuery.error as Error).message}
        </div>
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {basketsQuery.data?.map((basket) => (
            <BasketCard key={basket.id} basket={basket} />
          ))}
        </div>
      )}
    </main>
  )
}
