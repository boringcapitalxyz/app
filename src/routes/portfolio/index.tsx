import { createFileRoute } from '@tanstack/react-router'

import { PortfolioPage } from '@/client/features/portfolio'
import { prefetchQueryCacheFirst } from '@/client/integrations/tanstack-query/routePrefetch'

export const Route = createFileRoute('/portfolio/')({
  component: PortfolioPage,
  loader: async ({ context }) => {
    await prefetchQueryCacheFirst(
      context.queryClient,
      context.trpc.portfolio.getBenchmarks.queryOptions(),
    )
  },
})
