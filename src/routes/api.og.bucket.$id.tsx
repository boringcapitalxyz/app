import { createFileRoute } from '@tanstack/react-router'

import { getOrSetCache } from '@/server/lib/cache'
import { getIntentTokenMetadata } from '@/server/services/tokenMetadata'
import { getBasketById } from '@/server/store/baskets'
import { renderBucketOgPng } from '@/server/utils/og/bucketOgImage'

function guessSymbolFromAssetId(assetId: string): string {
  const trimmed = assetId.trim()
  if (!trimmed) return 'TOKEN'

  // Common formats:
  // - nep141:btc.omft.near -> BTC
  // - 1cs_v1:near:nep141:zec.omft.near -> ZEC
  const afterColon = trimmed.includes(':') ? trimmed.split(':').at(-1) : trimmed
  const firstPart = (afterColon ?? trimmed).split(/[./]/)[0] ?? trimmed
  const cleaned = firstPart.replace(/[^a-zA-Z0-9]/g, '')
  return (cleaned || 'TOKEN').slice(0, 10).toUpperCase()
}

async function handler({
  params,
}: {
  request: Request
  params: { id: string }
}): Promise<Response> {
  const bucketId = params.id

  const record = await getBasketById(bucketId)
  if (!record) {
    return new Response('Not found', { status: 404 })
  }

  const basket = record.basket

  const png = await getOrSetCache({
    key: `og:bucket:${basket.id}`,
    ttlMs: 5 * 60 * 1000,
    factory: async () => {
      const metaById = await getIntentTokenMetadata(
        basket.components.map((c) => c.assetId),
      )

      return renderBucketOgPng({
        bucketId: basket.id,
        name: basket.name,
        description: basket.description,
        components: basket.components.map((c) => ({
          assetId: c.assetId,
          weightBps: c.weightBps,
          symbol:
            metaById.get(c.assetId)?.symbol ??
            guessSymbolFromAssetId(c.assetId),
        })),
      })
    },
  })

  // DOM lib types expect `BufferSource` backed by `ArrayBuffer` (not `ArrayBufferLike`),
  // so convert to an `ArrayBuffer` to keep `tsc --noEmit` happy.
  const body = png.buffer.slice(
    png.byteOffset,
    png.byteOffset + png.byteLength,
  ) as ArrayBuffer

  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'image/png',
      'cache-control': 'public, max-age=300, s-maxage=86400',
      'x-content-type-options': 'nosniff',
    },
  })
}

export const Route = createFileRoute('/api/og/bucket/$id')({
  server: {
    handlers: {
      GET: handler,
    },
  },
})
