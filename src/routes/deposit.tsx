import { createFileRoute } from '@tanstack/react-router'

import { DepositPage } from '@/client/features/deposit'

export const Route = createFileRoute('/deposit')({
  component: DepositPage,
  loader: async ({ context }) => {
    await context.queryClient.prefetchQuery(
      context.trpc.deposit.tokens.queryOptions(),
    )
  },
})
