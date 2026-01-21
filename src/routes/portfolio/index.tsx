import { createFileRoute } from '@tanstack/react-router'

import { PortfolioPage } from '@/client/features/portfolio'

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
