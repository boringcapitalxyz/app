import { createFileRoute } from '@tanstack/react-router'

import { BucketPage } from '@/client/features/buckets'
import {
  fetchQueryCacheFirst,
  prefetchQueryCacheFirst,
} from '@/client/integrations/tanstack-query/routePrefetch'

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
  loader: async ({ context, params }) => {
    const bucketRes = await fetchQueryCacheFirst(
      context.queryClient,
      context.trpc.buckets.get.queryOptions({ id: params.id }),
    )

    const compareDays = bucketRes.pageConfig.compareDays

    void prefetchQueryCacheFirst(
      context.queryClient,
      context.trpc.buckets.compare.queryOptions({
        id: params.id,
        range: rangeFromCompareDays(compareDays),
      }),
    ).catch(() => undefined)

    return {
      bucket: {
        id: bucketRes.bucket.id,
        name: bucketRes.bucket.name,
        description: bucketRes.bucket.description,
      },
    }
  },
  head: ({ params, loaderData }) => {
    const bucket = loaderData?.bucket

    const origin = getPublicOrigin()
    const pageUrl = origin
      ? new URL(`/buckets/${params.id}`, origin).toString()
      : `/buckets/${params.id}`
    const ogImageUrl = origin
      ? new URL(`/api/og/bucket/${params.id}`, origin).toString()
      : `/api/og/bucket/${params.id}`

    const title = bucket?.name
      ? `${bucket.name} | The Boring Capital`
      : 'The Boring Capital'
    const description =
      bucket?.description.trim() || 'Diversified crypto exposure in one click.'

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

function BucketRoutePage() {
  const { id } = Route.useParams()
  return <BucketPage bucketId={id} />
}
