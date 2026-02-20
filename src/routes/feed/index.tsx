import { createFileRoute } from '@tanstack/react-router'

import { FeedPage } from '@/client/features/feed'
import { prefetchQueryCacheFirst } from '@/client/integrations/tanstack-query/routePrefetch'

export const Route = createFileRoute('/feed/')({
  component: FeedPage,
  loader: async ({ context }) => {
    await prefetchQueryCacheFirst(
      context.queryClient,
      context.trpc.feed.list.queryOptions({ limit: 25 }),
    )
  },
})
