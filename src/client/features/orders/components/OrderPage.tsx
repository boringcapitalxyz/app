import { useQuery } from '@tanstack/react-query'

import { QuotePreview } from './QuotePreview'
import { StatusTracker } from './StatusTracker'

import { useTRPC } from '@/client/integrations/trpc/react'

export function OrderPage({ orderId }: { orderId: string }) {
  const trpc = useTRPC()

  const orderQueryOptions = trpc.orders.pollStatus.queryOptions({
    orderId,
  })
  const orderQuery = useQuery({
    ...orderQueryOptions,
    refetchInterval: 2_000,
  })

  const order = orderQuery.data

  return (
    <main className="mt-4">
      <h1 className="text-t12 font-bold">ORDER</h1>
      <p className="mt-1 text-t10 text-muted">Track execution status.</p>

      {orderQuery.isLoading ? (
        <div className="mt-4 text-t10">Loading…</div>
      ) : orderQuery.error ? (
        <div className="mt-4 t-panel text-red-700">
          {orderQuery.error.message}
        </div>
      ) : !order ? (
        <div className="mt-4 text-t10">Not found</div>
      ) : (
        <div className="mt-4 grid gap-6 lg:grid-cols-2">
          <div className="space-y-6">
            <StatusTracker status={order.status} />
            <section className="t-panel">
              <h2 className="t-panel-title">LEGS</h2>
              <ul className="mt-4 space-y-2 text-t10">
                {order.swapLegs.map((leg, idx) => {
                  const quoteLeg = order.quote.legs.at(idx)
                  const label =
                    quoteLeg?.token?.symbol ??
                    quoteLeg?.assetId ??
                    leg.destinationAssetId
                  return (
                    <li
                      key={`${leg.depositAddress}:${idx}`}
                      className="flex items-start justify-between gap-4"
                    >
                      <span className="min-w-0 truncate">{label}</span>
                      <span className="font-mono tabular-nums">
                        {leg.amountInFormatted}
                      </span>
                      <span className="font-bold">{leg.status}</span>
                    </li>
                  )
                })}
              </ul>
            </section>
          </div>
          <div className="space-y-6">
            <QuotePreview preview={order.quote} />
          </div>
        </div>
      )}
    </main>
  )
}
