import { createFileRoute } from '@tanstack/react-router'

import { PortfolioPage } from '@/client/features/portfolio'

export const Route = createFileRoute('/portfolio/')({
  component: PortfolioPage,
  loader: async ({ context }) => {
    await context.queryClient.prefetchQuery(
      context.trpc.portfolio.getBenchmarks.queryOptions(),
    )
  },
})
