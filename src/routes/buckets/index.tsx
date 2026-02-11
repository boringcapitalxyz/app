import { createFileRoute } from '@tanstack/react-router'

import { BasketsPage } from '@/client/features/baskets'

export const Route = createFileRoute('/buckets/')({
  component: BasketsPage,
  loader: async ({ context }) => {
    await context.queryClient.prefetchQuery(
      context.trpc.baskets.listByOwner.queryOptions({
        ownerAccountId: 'system',
      }),
    )
  },
})
