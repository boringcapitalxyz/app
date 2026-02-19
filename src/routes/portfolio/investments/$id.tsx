import { createFileRoute } from '@tanstack/react-router'

import { InvestmentPage } from '@/client/features/portfolio'

export const Route = createFileRoute('/portfolio/investments/$id')({
  component: InvestmentRoutePage,
  loader: async ({ context, params }) => {
    await context.queryClient.prefetchQuery(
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
