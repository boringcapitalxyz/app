import { createFileRoute } from '@tanstack/react-router'

import { LeaderboardPage } from '@/client/features/leaderboard'

export const Route = createFileRoute('/leaderboard/')({
  component: LeaderboardPage,
  loader: async ({ context }) => {
    await context.queryClient.prefetchQuery(
      context.trpc.leaderboard.list.queryOptions({
        mode: 'ALL',
        limit: 100,
      }),
    )
  },
})
