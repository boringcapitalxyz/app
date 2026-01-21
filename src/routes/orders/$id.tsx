import { createFileRoute } from '@tanstack/react-router'

import { OrderPage } from '@/client/features/orders'

export const Route = createFileRoute('/orders/$id')({
  component: OrderRoutePage,
  loader: async ({ context, params }) => {
    await context.queryClient.prefetchQuery(
      context.trpc.orders.pollStatus.queryOptions({ orderId: params.id }),
    )
  },
})

function OrderRoutePage() {
  const { id } = Route.useParams()
  return <OrderPage orderId={id} />
}
