import { createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'

import { PnLDashboard } from '@/components/PnLDashboard'
import { useTRPC } from '@/integrations/trpc/react'

export const Route = createFileRoute('/portfolio/')({
  component: PortfolioPage,
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.prefetchQuery(
        context.trpc.portfolio.getHoldings.queryOptions(),
      ),
      context.queryClient.prefetchQuery(
        context.trpc.portfolio.getPnL.queryOptions(),
      ),
      context.queryClient.prefetchQuery(
        context.trpc.portfolio.getBenchmarks.queryOptions(),
      ),
    ])
  },
})

function PortfolioPage() {
  const trpc = useTRPC()

  const holdingsQuery = useQuery(trpc.portfolio.getHoldings.queryOptions())
  const pnlQuery = useQuery(trpc.portfolio.getPnL.queryOptions())
  const benchmarksQuery = useQuery(trpc.portfolio.getBenchmarks.queryOptions())

  const isLoading =
    holdingsQuery.isLoading || pnlQuery.isLoading || benchmarksQuery.isLoading
  const error = holdingsQuery.error || pnlQuery.error || benchmarksQuery.error

  return (
    <main className="mx-auto max-w-5xl px-4 py-6">
      {isLoading ? (
        <div className="text-sm">Loading…</div>
      ) : error ? (
        <div className="border-2 border-black bg-red-100 p-3 text-sm">
          {(error as Error).message}
        </div>
      ) : holdingsQuery.data && pnlQuery.data && benchmarksQuery.data ? (
        <PnLDashboard
          holdings={holdingsQuery.data}
          pnl={pnlQuery.data}
          benchmarks={benchmarksQuery.data}
        />
      ) : (
        <div className="text-sm">No data</div>
      )}
    </main>
  )
}
