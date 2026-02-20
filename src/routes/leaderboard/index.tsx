import { createFileRoute } from '@tanstack/react-router'

import { LeaderboardPage } from '@/client/features/leaderboard'
import { prefetchQueryCacheFirst } from '@/client/integrations/tanstack-query/routePrefetch'

export const Route = createFileRoute('/leaderboard/')({
  component: LeaderboardPage,
  loader: async ({ context }) => {
    await prefetchQueryCacheFirst(
      context.queryClient,
      context.trpc.leaderboard.list.queryOptions({
        mode: 'ALL',
        limit: 100,
      }),
    )
  },
})
