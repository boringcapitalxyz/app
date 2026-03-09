import { createFileRoute } from '@tanstack/react-router'

import { getOrSetCache } from '@/server/lib/cache'
import { normalizeUnknownError } from '@/server/lib/errors/normalizeUnknownError'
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

function imagePngResponse(
  png: Uint8Array,
  headers?: Record<string, string | undefined>,
): Response {
  const body = png.buffer.slice(
    png.byteOffset,
    png.byteOffset + png.byteLength,
  ) as ArrayBuffer
  const responseHeaders = new Headers(OG_IMAGE_HEADERS)
  for (const [key, value] of Object.entries(headers ?? {})) {
    if (value) responseHeaders.set(key, value)
  }

  return new Response(body, {
    status: 200,
    headers: responseHeaders,
  })
}

function logInvestmentOgError(args: {
  deps: InvestmentOgDeps
  investmentId: string
  event:
    | 'investment_og_fallback'
    | 'investment_og_token_meta_failed'
    | 'investment_og_accounting_failed'
  stage:
    | 'investment_lookup'
    | 'bucket_lookup'
    | 'metadata_fetch'
    | 'accounting_fetch'
    | 'render'
  error: unknown
}) {
  const normalized = normalizeUnknownError({
    error: args.error,
    requestId: crypto.randomUUID(),
    path: '/api/og/investment/$id',
    input: {
      investmentId: args.investmentId,
      stage: args.stage,
    },
  })

  args.deps.logError({
    event: args.event,
    investmentId: args.investmentId,
    stage: args.stage,
    requestId: normalized.appError.debug.requestId,
    path: normalized.appError.debug.path,
    domain: normalized.appError.machine.domain,
    reason: normalized.appError.machine.reason,
    code: normalized.appError.machine.code,
    userMessage: normalized.appError.user.message,
    retryable: normalized.appError.debug.retryable,
    causeName: normalized.internalDebug.causeName,
    causeMessage: normalized.internalDebug.causeMessage,
    input: normalized.internalDebug.input,
  })

  return normalized.appError.debug.requestId
}

function fallbackPngResponse(args: {
  deps: InvestmentOgDeps
  investmentId: string
  stage: 'investment_lookup' | 'bucket_lookup' | 'render'
  error: unknown
}): Response {
  const requestId = logInvestmentOgError({
    deps: args.deps,
    investmentId: args.investmentId,
    event: 'investment_og_fallback',
    stage: args.stage,
    error: args.error,
  })

  return imagePngResponse(args.deps.renderInvestmentOgFallbackPng(), {
    'x-request-id': requestId,
  })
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
    logInvestmentOgError({
      deps,
      investmentId,
      event: 'investment_og_token_meta_failed',
      stage: 'metadata_fetch',
      error,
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
    logInvestmentOgError({
      deps,
      investmentId,
      event: 'investment_og_accounting_failed',
      stage: 'accounting_fetch',
      error,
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
