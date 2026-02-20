import { createFileRoute } from '@tanstack/react-router'

import { InvestmentPage } from '@/client/features/portfolio'
import { prefetchQueryCacheFirst } from '@/client/integrations/tanstack-query/routePrefetch'

export const Route = createFileRoute('/portfolio/investments/$id')({
  component: InvestmentRoutePage,
  loader: async ({ context, params }) => {
    await prefetchQueryCacheFirst(
      context.queryClient,
      context.trpc.portfolio.getInvestmentPage.queryOptions({
        investmentId: params.id,
      }),
    )
  },
})

function InvestmentRoutePage() {
  const { id } = Route.useParams()
  return <InvestmentPage investmentId={id} />
}
