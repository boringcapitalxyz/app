import { createFileRoute } from '@tanstack/react-router'

import { BucketsPage } from '@/client/features/buckets'
import { prefetchQueryCacheFirst } from '@/client/integrations/tanstack-query/routePrefetch'

export const Route = createFileRoute('/buckets/')({
  component: BucketsPage,
  loader: async ({ context }) => {
    await prefetchQueryCacheFirst(
      context.queryClient,
      context.trpc.buckets.listByOwner.queryOptions({
        ownerAccountId: 'system',
      }),
    )
  },
})
