import { createFileRoute } from '@tanstack/react-router'

import { InvestmentPage } from '@/client/features/portfolio'
import {
  fetchQueryCacheFirst,
  prefetchQueryCacheFirst,
} from '@/client/integrations/tanstack-query/routePrefetch'

function getPublicOrigin(): string | null {
  if (typeof window !== 'undefined') return window.location.origin

  const raw = (process.env.APP_PUBLIC_BASE_URL ?? '').trim()
  if (!raw) return null

  try {
    return new URL(raw).origin
  } catch {
    return null
  }
}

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
    if (pendingOrderId) {
      await prefetchQueryCacheFirst(
        context.queryClient,
        context.trpc.orders.pollStatus.queryOptions({
          orderId: pendingOrderId,
        }),
      ).catch(() => undefined)
    }

    return {
      investment: investmentPage
        ? {
            bucketName: investmentPage.bucketName,
            status: investmentPage.investment.status,
            pnlPct: investmentPage.pnlPct,
          }
        : null,
    }
  },
  head: ({ params, loaderData }) => {
    const investment = loaderData?.investment
    const origin = getPublicOrigin()
    const pageUrl = origin
      ? new URL(`/portfolio/investments/${params.id}`, origin).toString()
      : `/portfolio/investments/${params.id}`
    const ogImageUrl = origin
      ? new URL(`/api/og/investment/${params.id}`, origin).toString()
      : `/api/og/investment/${params.id}`

    const title = investment?.bucketName
      ? `${investment.bucketName} Investment | The Boring Capital`
      : 'Investment | The Boring Capital'

    const pnlPctNumber =
      investment?.pnlPct !== undefined ? Number(investment.pnlPct) : NaN
    const pnlLabel = Number.isFinite(pnlPctNumber)
      ? `${pnlPctNumber > 0 ? '+' : ''}${pnlPctNumber.toFixed(2)}%`
      : null
    const statusLabel = investment?.status
      ? investment.status.toLowerCase()
      : 'active'
    const description = investment
      ? `${investment.bucketName} investment is ${statusLabel}${
          pnlLabel ? ` with ${pnlLabel} return.` : '.'
        }`
      : 'Track your bucket investment performance over time.'

    return {
      meta: [
        { title },
        { name: 'description', content: description },

        { property: 'og:title', content: title },
        { property: 'og:description', content: description },
        { property: 'og:type', content: 'website' },
        { property: 'og:url', content: pageUrl },
        { property: 'og:image', content: ogImageUrl },
        { property: 'og:image:width', content: '1200' },
        { property: 'og:image:height', content: '630' },
        { property: 'og:image:alt', content: title },

        { name: 'twitter:card', content: 'summary_large_image' },
        { name: 'twitter:title', content: title },
        { name: 'twitter:description', content: description },
        { name: 'twitter:image', content: ogImageUrl },
      ],
      links: origin
        ? [
            {
              rel: 'canonical',
              href: pageUrl,
            },
          ]
        : [],
    }
  },
})

function InvestmentRoutePage() {
  const { id } = Route.useParams()
  return <InvestmentPage investmentId={id} />
}
