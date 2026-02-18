import { createFileRoute } from '@tanstack/react-router'

import { BucketsPage } from '@/client/features/buckets'

export const Route = createFileRoute('/buckets/')({
  component: BucketsPage,
  loader: async ({ context }) => {
    await context.queryClient.prefetchQuery(
      context.trpc.buckets.listByOwner.queryOptions({
        ownerAccountId: 'system',
      }),
    )
  },
})
