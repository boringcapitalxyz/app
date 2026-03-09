import { createFileRoute } from '@tanstack/react-router'

import { getOrSetCache } from '@/server/lib/cache'
import { logger } from '@/server/lib/logger'
import { getIntentTokenMetadata } from '@/server/services/tokenMetadata'
import { getBucketById } from '@/server/store/buckets'
import {
  renderBucketOgFallbackPng,
  renderBucketOgPng,
} from '@/server/utils/og/bucketOgImage'
import { resolveDisplayTokenSymbol } from '@/shared/domain/displayTokenSymbol'
import { getTokenIconSrc } from '@/shared/domain/tokenIcons'

const OG_IMAGE_HEADERS = {
  'content-type': 'image/png',
  'cache-control': 'public, max-age=300, s-maxage=86400',
  'x-content-type-options': 'nosniff',
} as const

type BucketOgDeps = {
  getBucketById: typeof getBucketById
  getIntentTokenMetadata: typeof getIntentTokenMetadata
  getOrSetCache: typeof getOrSetCache
  renderBucketOgPng: typeof renderBucketOgPng
  renderBucketOgFallbackPng: typeof renderBucketOgFallbackPng
  logError: (payload: Record<string, unknown>) => void
}

const DEFAULT_DEPS: BucketOgDeps = {
  getBucketById,
  getIntentTokenMetadata,
  getOrSetCache,
  renderBucketOgPng,
  renderBucketOgFallbackPng,
  logError: (payload) => logger.error(payload),
}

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

function errorToLogValue(err: unknown): string {
  if (err instanceof Error) return `${err.name}: ${err.message}`
  return String(err)
}

function imagePngResponse(png: Uint8Array): Response {
  // DOM lib types expect `BufferSource` backed by `ArrayBuffer` (not `ArrayBufferLike`),
  // so convert to an `ArrayBuffer` to keep `tsc --noEmit` happy.
  const body = png.buffer.slice(
    png.byteOffset,
    png.byteOffset + png.byteLength,
  ) as ArrayBuffer

  return new Response(body, {
    status: 200,
    headers: OG_IMAGE_HEADERS,
  })
}

function fallbackPngResponse(args: {
  deps: BucketOgDeps
  bucketId: string
  stage: 'bucket_lookup' | 'metadata_fetch' | 'render'
  error: unknown
}): Response {
  args.deps.logError({
    event: 'bucket_og_fallback',
    bucketId: args.bucketId,
    stage: args.stage,
    error: errorToLogValue(args.error),
  })

  return imagePngResponse(args.deps.renderBucketOgFallbackPng())
}

export async function renderBucketOgResponse(
  bucketId: string,
  deps: BucketOgDeps = DEFAULT_DEPS,
): Promise<Response> {
  let record: Awaited<ReturnType<typeof getBucketById>>
  try {
    record = await deps.getBucketById(bucketId)
  } catch (error) {
    return fallbackPngResponse({
      deps,
      bucketId,
      stage: 'bucket_lookup',
      error,
    })
  }

  if (!record) return new Response('Not found', { status: 404 })

  const bucket = record.bucket
  let metaById: Awaited<ReturnType<typeof getIntentTokenMetadata>> = new Map()
  try {
    metaById = await deps.getIntentTokenMetadata(
      bucket.components.map((c) => c.assetId),
    )
  } catch (error) {
    deps.logError({
      event: 'bucket_og_metadata_failed',
      bucketId,
      stage: 'metadata_fetch',
      error: errorToLogValue(error),
    })
  }

  let png: Uint8Array
  try {
    png = await deps.getOrSetCache({
      key: `og:bucket:${bucket.id}`,
      ttlMs: 5 * 60 * 1000,
      factory: () =>
        Promise.resolve(
          deps.renderBucketOgPng({
            bucketId: bucket.id,
            name: bucket.name,
            description: bucket.description,
            components: bucket.components.map((c) => ({
              assetId: c.assetId,
              weightBps: c.weightBps,
              icon: getTokenIconSrc(c.assetId),
              symbol: resolveDisplayTokenSymbol({
                assetId: c.assetId,
                symbol:
                  metaById.get(c.assetId)?.symbol ??
                  guessSymbolFromAssetId(c.assetId),
              }),
            })),
          }),
        ),
    })
  } catch (error) {
    return fallbackPngResponse({ deps, bucketId, stage: 'render', error })
  }

  return imagePngResponse(png)
}

async function handler({
  params,
}: {
  request: Request
  params: { id: string }
}): Promise<Response> {
  return await renderBucketOgResponse(params.id)
}

export const Route = createFileRoute('/api/og/bucket/$id')({
  server: {
    handlers: {
      GET: handler,
    },
  },
})
