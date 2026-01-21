import { createFileRoute } from '@tanstack/react-router'

import { BasketPage } from '@/client/features/baskets'
import { getBasketPageCatalogConfig } from '@/server/mocks/catalog'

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
          days: compareDays,
        }),
      ),
    ])
  },
})

function BasketRoutePage() {
  const { id } = Route.useParams()
  return <BasketPage basketId={id} />
}
