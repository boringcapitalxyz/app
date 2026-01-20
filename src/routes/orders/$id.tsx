import { createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'

import { DepositPanel } from '@/components/DepositPanel'
import { QuotePreview } from '@/components/QuotePreview'
import { StatusTracker } from '@/components/StatusTracker'
import { useTRPC } from '@/integrations/trpc/react'

export const Route = createFileRoute('/orders/$id')({
  component: OrderPage,
  loader: async ({ context, params }) => {
    await context.queryClient.prefetchQuery(
      context.trpc.orders.pollStatus.queryOptions({ orderId: params.id }),
    )
  },
})

function OrderPage() {
  const { id } = Route.useParams()
  const trpc = useTRPC()

  const orderQueryOptions = trpc.orders.pollStatus.queryOptions({ orderId: id })
  const orderQuery = useQuery({
    ...orderQueryOptions,
    refetchInterval: 2_000,
  })

  const order = orderQuery.data

  return (
    <main className="mx-auto max-w-5xl px-4 py-6">
      <h1 className="text-2xl font-bold">Order</h1>
      <p className="mt-1 text-sm opacity-80">Track execution behind one CTA.</p>

      {orderQuery.isLoading ? (
        <div className="mt-6 text-sm">Loading…</div>
      ) : orderQuery.error ? (
        <div className="mt-6 border-2 border-black bg-red-100 p-3 text-sm">
          {(orderQuery.error as Error).message}
        </div>
      ) : !order ? (
        <div className="mt-6 text-sm">Not found</div>
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <div className="space-y-6">
            <StatusTracker status={order.status} />
            <DepositPanel order={order} />
          </div>
          <div className="space-y-6">
            <QuotePreview preview={order.quote} />
          </div>
        </div>
      )}
    </main>
  )
}
