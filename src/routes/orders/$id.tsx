import { createFileRoute, useLocation } from '@tanstack/react-router'

import { OrderPage } from '@/client/features/orders'

export const Route = createFileRoute('/orders/$id')({
  component: OrderRoutePage,
  loader: async ({ context, params }) => {
    await context.queryClient.prefetchQuery(
      context.trpc.orders.pollStatus.queryOptions({ orderId: params.id }),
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
