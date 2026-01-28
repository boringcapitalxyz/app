import { createFileRoute } from '@tanstack/react-router'

import { BasketPage } from '@/client/features/baskets'
import { getBasketPageCatalogConfig } from '@/server/mocks/catalog'

function rangeFromCompareDays(days: number): '1d' | '7d' | '1m' | '3m' | '1y' {
  if (days <= 1) return '1d'
  if (days <= 7) return '7d'
  if (days <= 30) return '1m'
  if (days <= 90) return '3m'
  return '1y'
}

export const Route = createFileRoute('/baskets/$id')({
  component: BasketRoutePage,
  loader: async ({ context, params }) => {
    const { compareDays } = getBasketPageCatalogConfig(params.id)
    await Promise.all([
      context.queryClient.prefetchQuery(
        context.trpc.baskets.get.queryOptions({ id: params.id }),
      ),
      context.queryClient.prefetchQuery(
        context.trpc.baskets.compare.queryOptions({
          id: params.id,
          range: rangeFromCompareDays(compareDays),
        }),
      ),
    ])
  },
})

function BasketRoutePage() {
  const { id } = Route.useParams()
  return <BasketPage basketId={id} />
}
