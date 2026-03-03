import { createFileRoute } from '@tanstack/react-router'

import { getOrSetCache } from '@/server/lib/cache'
import { logger } from '@/server/lib/logger'
import { getTokenDisplayByAssetIds } from '@/server/services/tokenDisplay'
import { computeInvestmentAccounting } from '@/server/services/investmentAccounting'
import { getBucketById } from '@/server/store/buckets'
import { getInvestmentById } from '@/server/store/investments'
import {
  renderInvestmentOgFallbackPng,
  renderInvestmentOgPng,
} from '@/server/utils/og/investmentOgImage'
import { formatPct, formatUsd } from '@/shared/format'

const OG_IMAGE_HEADERS = {
  'content-type': 'image/png',
  'cache-control': 'public, max-age=300, s-maxage=86400',
  'x-content-type-options': 'nosniff',
} as const

type InvestmentOgDeps = {
  getInvestmentById: typeof getInvestmentById
  getBucketById: typeof getBucketById
  getTokenDisplayByAssetIds: typeof getTokenDisplayByAssetIds
  computeInvestmentAccounting: typeof computeInvestmentAccounting
  getOrSetCache: typeof getOrSetCache
  renderInvestmentOgPng: typeof renderInvestmentOgPng
  renderInvestmentOgFallbackPng: typeof renderInvestmentOgFallbackPng
  logError: (payload: Record<string, unknown>) => void
}

const DEFAULT_DEPS: InvestmentOgDeps = {
  getInvestmentById,
  getBucketById,
  getTokenDisplayByAssetIds,
  computeInvestmentAccounting,
  getOrSetCache,
  renderInvestmentOgPng,
  renderInvestmentOgFallbackPng,
  logError: (payload) => logger.error(payload),
}

function guessSymbolFromAssetId(assetId: string): string {
  const trimmed = assetId.trim()
  if (!trimmed) return 'TOKEN'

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
  deps: InvestmentOgDeps
  investmentId: string
  stage: 'investment_lookup' | 'bucket_lookup' | 'render'
  error: unknown
}): Response {
  args.deps.logError({
    event: 'investment_og_fallback',
    investmentId: args.investmentId,
    stage: args.stage,
    error: errorToLogValue(args.error),
  })

  return imagePngResponse(args.deps.renderInvestmentOgFallbackPng())
}

export async function renderInvestmentOgResponse(
  investmentId: string,
  deps: InvestmentOgDeps = DEFAULT_DEPS,
): Promise<Response> {
  let investment: Awaited<ReturnType<typeof getInvestmentById>>
  try {
    investment = await deps.getInvestmentById(investmentId)
  } catch (error) {
    return fallbackPngResponse({
      deps,
      investmentId,
      stage: 'investment_lookup',
      error,
    })
  }

  if (!investment) return new Response('Not found', { status: 404 })

  let bucketRecord: Awaited<ReturnType<typeof getBucketById>>
  try {
    bucketRecord = await deps.getBucketById(investment.bucketId, {
      bucketVersion: investment.bucketVersion,
    })
  } catch (error) {
    return fallbackPngResponse({
      deps,
      investmentId,
      stage: 'bucket_lookup',
      error,
    })
  }

  if (!bucketRecord) return new Response('Not found', { status: 404 })

  const bucketComponents =
    investment.componentsSnapshot ?? bucketRecord.bucket.components

  let tokenByAssetId: Awaited<ReturnType<typeof getTokenDisplayByAssetIds>> =
    new Map()
  try {
    tokenByAssetId = await deps.getTokenDisplayByAssetIds(
      bucketComponents.map((component) => component.assetId),
    )
  } catch (error) {
    deps.logError({
      event: 'investment_og_token_meta_failed',
      investmentId,
      stage: 'metadata_fetch',
      error: errorToLogValue(error),
    })
  }

  let investedUsd = '0.00'
  let valueUsd = '0.00'
  let pnlUsd = '0.00'
  let pnlPct = '0.00'
  let asOf: Date | null = null
  try {
    const accountingSnapshot = await deps.computeInvestmentAccounting({
      investments: [investment],
    })
    const accounting = accountingSnapshot.byInvestmentId.get(investment.id)
    investedUsd = formatUsd(accounting?.investedUsd ?? 0)
    valueUsd = formatUsd(accounting?.currentValueUsd ?? 0)
    pnlUsd = formatUsd(accounting?.pnlUsd ?? 0)
    pnlPct = formatPct(accounting?.pnlPct ?? 0)
    asOf = accountingSnapshot.asOf
  } catch (error) {
    deps.logError({
      event: 'investment_og_accounting_failed',
      investmentId,
      stage: 'accounting_fetch',
      error: errorToLogValue(error),
    })
  }

  let png: Uint8Array
  try {
    png = await deps.getOrSetCache({
      key: `og:investment:${investment.id}`,
      ttlMs: 5 * 60 * 1000,
      factory: () =>
        Promise.resolve(
          deps.renderInvestmentOgPng({
            investmentId: investment.id,
            bucketName: bucketRecord.bucket.name,
            status: investment.status,
            investedUsd,
            valueUsd,
            pnlUsd,
            pnlPct,
            openAt: investment.openAt ?? investment.createdAt,
            closeAt: investment.closeAt ?? null,
            asOf,
            components: bucketComponents.map((component) => ({
              assetId: component.assetId,
              weightBps: component.weightBps,
              icon: tokenByAssetId.get(component.assetId)?.icon,
              symbol:
                tokenByAssetId.get(component.assetId)?.symbol ??
                guessSymbolFromAssetId(component.assetId),
            })),
          }),
        ),
    })
  } catch (error) {
    return fallbackPngResponse({ deps, investmentId, stage: 'render', error })
  }

  return imagePngResponse(png)
}

async function handler({
  params,
}: {
  request: Request
  params: { id: string }
}): Promise<Response> {
  return await renderInvestmentOgResponse(params.id)
}

export const Route = createFileRoute('/api/og/investment/$id')({
  server: {
    handlers: {
      GET: handler,
    },
  },
})
