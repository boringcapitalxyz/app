import { createFileRoute } from '@tanstack/react-router'

import { BasketPage } from '@/client/features/baskets'

function rangeFromCompareDays(days: number): '1d' | '7d' | '1m' | '3m' | '1y' {
  if (days <= 1) return '1d'
  if (days <= 7) return '7d'
  if (days <= 30) return '1m'
  if (days <= 90) return '3m'
  return '1y'
}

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

export const Route = createFileRoute('/buckets/$id')({
  component: BucketRoutePage,
  head: ({ params, loaderData }) => {
    const basket = loaderData?.basket

    const origin = getPublicOrigin()
    const pageUrl = origin
      ? new URL(`/buckets/${params.id}`, origin).toString()
      : `/buckets/${params.id}`
    const ogImageUrl = origin
      ? new URL(`/api/og/bucket/${params.id}`, origin).toString()
      : `/api/og/bucket/${params.id}`

    const title = basket?.name
      ? `${basket.name} | Crypto Bucket Builder`
      : 'Crypto Bucket Builder'
    const description =
      basket?.description?.trim() || 'Diversified crypto exposure in one click.'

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
  loader: async ({ context, params }) => {
    const bucketRes = await context.queryClient.fetchQuery(
      context.trpc.baskets.get.queryOptions({ id: params.id }),
    )

    const compareDays = bucketRes.pageConfig.compareDays

    await context.queryClient.prefetchQuery(
      context.trpc.baskets.compare.queryOptions({
        id: params.id,
        range: rangeFromCompareDays(compareDays),
      }),
    )

    return {
      basket: {
        id: bucketRes.basket.id,
        name: bucketRes.basket.name,
        description: bucketRes.basket.description,
      },
    }
  },
})

function BucketRoutePage() {
  const { id } = Route.useParams()
  return <BasketPage basketId={id} />
}
