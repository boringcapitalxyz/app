import { createFileRoute } from '@tanstack/react-router'

import { InvestmentPage } from '@/client/features/portfolio'
import {
  fetchQueryCacheFirst,
  prefetchQueryCacheFirst,
} from '@/client/integrations/tanstack-query/routePrefetch'

export const Route = createFileRoute('/portfolio/investments/$id')({
  component: InvestmentRoutePage,
  loader: async ({ context, params }) => {
    const investmentPage = await fetchQueryCacheFirst(
      context.queryClient,
      context.trpc.portfolio.getInvestmentPage.queryOptions({
        investmentId: params.id,
      }),
    )

    const pendingOrderId = investmentPage?.investment.pendingOrderId
    if (!pendingOrderId) return

    await prefetchQueryCacheFirst(
      context.queryClient,
      context.trpc.orders.pollStatus.queryOptions({
        orderId: pendingOrderId,
      }),
    ).catch(() => undefined)
  },
})

function InvestmentRoutePage() {
  const { id } = Route.useParams()
  return <InvestmentPage investmentId={id} />
}
