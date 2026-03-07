import { createFileRoute, useLocation } from '@tanstack/react-router'

import { OrderPage } from '@/client/features/orders'
import { prefetchQueryCacheFirst } from '@/client/integrations/tanstack-query/routePrefetch'

export const Route = createFileRoute('/orders/$id')({
  component: OrderRoutePage,
  loader: async ({ context, params }) => {
    await prefetchQueryCacheFirst(
      context.queryClient,
      context.trpc.orders.getPersistedSnapshot.queryOptions({
        orderId: params.id,
      }),
    )
  },
})

function shouldEnableSuccessRedirectFromState(state: unknown): boolean {
  if (!state || typeof state !== 'object') return false

  return (
    (state as { redirectOnSuccessFrom?: unknown }).redirectOnSuccessFrom ===
    'bucket-buy'
  )
}

function OrderRoutePage() {
  const { id } = Route.useParams()
  const location = useLocation()

  return (
    <OrderPage
      orderId={id}
      enableSuccessCountdownRedirect={shouldEnableSuccessRedirectFromState(
        location.state,
      )}
    />
  )
}
