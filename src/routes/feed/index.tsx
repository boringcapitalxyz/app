import { createFileRoute } from '@tanstack/react-router'

import { FeedPage } from '@/client/features/feed'

export const Route = createFileRoute('/feed/')({
  component: FeedPage,
  loader: async ({ context }) => {
    await context.queryClient.prefetchQuery(
      context.trpc.feed.list.queryOptions({ limit: 25 }),
    )
  },
})
