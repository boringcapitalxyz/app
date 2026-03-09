import { z } from 'zod'

import { protectedProcedure, publicProcedure } from '../init'
import { rethrowMarketDataErrorAsTRPC } from './marketDataErrors'

import type { TRPCRouterRecord } from '@trpc/server'

import type { Bucket, BucketComparison, Token } from '@/shared/domain/types'
import { BucketComponentSchema } from '@/shared/domain/types'
import { resolveDisplayTokenSymbol } from '@/shared/domain/displayTokenSymbol'
import { getTokenIconSrc } from '@/shared/domain/tokenIcons'
import {
  createAppError,
  createFieldError,
  createValidationAppError,
} from '@/server/lib/errors/appError'
import {
  canonicalizeBucketComponentAssetIds,
  getCanonicalBucketComponentAssetIdMap,
  isOneClickAliasAssetId,
} from '@/server/services/componentAssetCanonicalization'
import { getFundingTokens } from '@/server/services/fundingTokens'
import { getBucketComparison } from '@/server/services/marketData'
import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import { getIntentTokenMetadata } from '@/server/services/tokenMetadata'
import { getBucketComponentMarketStatsSnapshotByAssetId } from '@/server/services/bucketComponentMarketStats'
import { getTokenDisplayByAssetIds } from '@/server/services/tokenDisplay'
import {
  createBucket,
  getBucketById,
  listBuckets,
} from '@/server/store/buckets'
import {
  ONECLICK_NOT_CONFIGURED_MESSAGE,
  isOneClickConfigured,
} from '@/server/utils/oneclick'

const BucketCompareRangeSchema = z.enum(['1d', '7d', '1m', '3m', '1y'])
const BucketCreateBenchmarkIds = ['bitcoin', 'sp500', 'gold'] as const

const BucketCreateComponentSchema = z.object({
  assetId: z.string().min(1),
  weightBps: z.number().int().min(1).max(10_000),
})

type BucketComponentTokenOption = {
  id: string
  symbol: string
  blockchain: string
  icon?: string
  volume24hUsd?: number
}

function resolveTokenVolume24hUsd(token: {
  volume24hUsd?: number
  volumeUsd24h?: number
  usdVolume24h?: number
  dailyVolumeUsd?: number
  volume24h?: number
}): number | undefined {
  const candidates = [
    token.volume24hUsd,
    token.volumeUsd24h,
    token.usdVolume24h,
    token.dailyVolumeUsd,
    token.volume24h,
  ]
  return candidates.find((value) => Number.isFinite(value))
}

function shouldReplaceTokenOption(
  existing: BucketComponentTokenOption,
  candidate: BucketComponentTokenOption,
): boolean {
  const existingVolume =
    typeof existing.volume24hUsd === 'number' &&
    Number.isFinite(existing.volume24hUsd)
      ? existing.volume24hUsd
      : Number.NEGATIVE_INFINITY
  const candidateVolume =
    typeof candidate.volume24hUsd === 'number' &&
    Number.isFinite(candidate.volume24hUsd)
      ? candidate.volume24hUsd
      : Number.NEGATIVE_INFINITY

  if (candidateVolume !== existingVolume)
    return candidateVolume > existingVolume
  if (!existing.icon && candidate.icon) return true
  return false
}

function createBucketComponentsFieldError(message: string) {
  return createFieldError({
    field: 'components',
    reason: 'FIELD_INVALID',
    message,
  })
}

async function listBucketComponentTokens(): Promise<
  Array<BucketComponentTokenOption>
> {
  if (!isOneClickConfigured()) {
    throw createAppError({
      domain: 'CONFIG',
      reason: 'ONECLICK_NOT_CONFIGURED',
      userMessage: ONECLICK_NOT_CONFIGURED_MESSAGE,
    })
  }

  const oneClickTokens = await getOneClickTokenList()
  const canonicalByAssetId = await getCanonicalBucketComponentAssetIdMap(
    oneClickTokens.map((t) => t.assetId),
  )
  const canonicalIds = oneClickTokens
    .map((t) => canonicalByAssetId.get(t.assetId) ?? t.assetId)
    .filter((id) => !isOneClickAliasAssetId(id))
  const metaById = await getIntentTokenMetadata(
    Array.from(
      new Set([...oneClickTokens.map((t) => t.assetId), ...canonicalIds]),
    ),
  )

  const byCanonicalId = new Map<string, BucketComponentTokenOption>()

  for (const token of oneClickTokens) {
    const canonicalId = canonicalByAssetId.get(token.assetId) ?? token.assetId
    if (isOneClickAliasAssetId(canonicalId)) continue

    const meta = metaById.get(canonicalId) ?? metaById.get(token.assetId)
    const candidate: BucketComponentTokenOption = {
      id: canonicalId,
      symbol: resolveDisplayTokenSymbol({
        assetId: canonicalId,
        symbol: meta?.symbol ?? token.symbol,
      }),
      blockchain: token.blockchain,
      icon:
        getTokenIconSrc(canonicalId) ??
        getTokenIconSrc(token.assetId) ??
        meta?.icon,
      volume24hUsd: resolveTokenVolume24hUsd(token),
    }

    const existing = byCanonicalId.get(canonicalId)
    if (!existing || shouldReplaceTokenOption(existing, candidate)) {
      byCanonicalId.set(canonicalId, candidate)
    }
  }

  return Array.from(byCanonicalId.values()).sort((a, b) =>
    a.symbol.localeCompare(b.symbol),
  )
}

async function enrichBucketsWithComponentMetadata(
  buckets: Array<Bucket>,
): Promise<Array<Bucket>> {
  const componentIds = buckets.flatMap((b) =>
    b.components.map((c) => c.assetId),
  )
  const [tokenById, marketStatsSnapshot] = await Promise.all([
    getTokenDisplayByAssetIds(componentIds),
    getBucketComponentMarketStatsSnapshotByAssetId(componentIds),
  ])
  const marketStatsByAssetId = marketStatsSnapshot.statsByAssetId
  const priceAsOf = marketStatsSnapshot.asOf

  return buckets.map((b) => ({
    ...b,
    priceAsOf,
    components: b.components.map((c) => {
      const token = tokenById.get(c.assetId)
      const stats = marketStatsByAssetId.get(c.assetId)
      return {
        ...c,
        ...(token ? { token } : {}),
        ...(stats ?? {}),
      }
    }),
  }))
}

export const bucketsRouter = {
  list: publicProcedure.query(async () => {
    const buckets = await listBuckets()
    return await enrichBucketsWithComponentMetadata(buckets)
  }),

  listByOwner: publicProcedure
    .input(z.object({ ownerAccountId: z.string().min(1) }))
    .query(async ({ input }) => {
      const buckets = await listBuckets({
        ownerAccountId: input.ownerAccountId,
      })
      return await enrichBucketsWithComponentMetadata(buckets)
    }),

  componentTokens: publicProcedure.query(async () => {
    return await listBucketComponentTokens()
  }),

  create: protectedProcedure
    .input(
      z.object({
        id: z.string().min(1),
        name: z.string().min(1),
        description: z.string().trim().optional().default(''),
        components: z.array(BucketCreateComponentSchema).min(1).max(32),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const existing = await getBucketById(input.id)
      if (existing) {
        throw createAppError({
          domain: 'BUCKET',
          reason: 'ID_CONFLICT',
          debug: {
            entityId: input.id,
          },
          internalDebug: {
            entityId: input.id,
          },
        })
      }

      const canonicalAssetIds = await canonicalizeBucketComponentAssetIds(
        input.components.map((c) => c.assetId),
      )
      const components = input.components.map((component, idx) => ({
        assetId: canonicalAssetIds[idx] ?? component.assetId.trim(),
        weightBps: component.weightBps,
      }))

      const unresolvedAliases = components
        .map((c) => c.assetId)
        .filter(isOneClickAliasAssetId)
      if (unresolvedAliases.length > 0) {
        throw createAppError({
          domain: 'BUCKET',
          reason: 'COMPONENT_ALIAS_UNRESOLVED',
          debug: {
            fieldErrors: [
              createBucketComponentsFieldError(
                'Refresh the token list and reselect the bucket components.',
              ),
            ],
          },
          internalDebug: {
            input: {
              unresolvedAliases,
            },
          },
        })
      }

      const uniqueComponents = new Set(components.map((c) => c.assetId))
      if (uniqueComponents.size !== components.length) {
        const duplicates = components
          .map((component) => component.assetId)
          .filter((assetId, idx, values) => values.indexOf(assetId) !== idx)

        throw createAppError({
          domain: 'BUCKET',
          reason: 'COMPONENT_DUPLICATE',
          debug: {
            fieldErrors: [
              createBucketComponentsFieldError(
                'Bucket components must be unique.',
              ),
            ],
          },
          internalDebug: {
            input: {
              duplicates: Array.from(new Set(duplicates)),
            },
          },
        })
      }

      const totalWeightBps = components.reduce((sum, c) => sum + c.weightBps, 0)
      if (totalWeightBps !== 10_000) {
        throw createAppError({
          domain: 'BUCKET',
          reason: 'WEIGHTS_TOTAL_INVALID',
          debug: {
            fieldErrors: [
              createBucketComponentsFieldError('Weights must add up to 100%.'),
            ],
          },
          internalDebug: {
            input: {
              totalWeightBps,
            },
          },
        })
      }

      return await createBucket({
        id: input.id,
        ownerAccountId: ctx.session.intentsUserId,
        name: input.name,
        description: input.description,
        riskTag: 'custom',
        benchmarkIds: Array.from(BucketCreateBenchmarkIds),
        components,
      })
    }),

  get: publicProcedure
    .input(z.object({ id: z.string().min(1) }))
    .query(async ({ input }) => {
      const record = await getBucketById(input.id)
      if (!record) {
        throw createAppError({
          domain: 'BUCKET',
          reason: 'NOT_FOUND',
          debug: {
            entityId: input.id,
          },
          internalDebug: {
            entityId: input.id,
          },
        })
      }

      const bucket = record.bucket
      const componentIds = bucket.components.map((c) => c.assetId)
      const [tokenById, marketStatsSnapshot] = await Promise.all([
        getTokenDisplayByAssetIds(componentIds),
        getBucketComponentMarketStatsSnapshotByAssetId(componentIds),
      ])
      const marketStatsByAssetId = marketStatsSnapshot.statsByAssetId
      const enrichedBucket: Bucket = {
        ...bucket,
        priceAsOf: marketStatsSnapshot.asOf,
        components: bucket.components.map((c) => {
          const token = tokenById.get(c.assetId)
          const stats = marketStatsByAssetId.get(c.assetId)
          return {
            ...c,
            ...(token ? { token } : {}),
            ...(stats ?? {}),
          }
        }),
      }

      return {
        bucket: enrichedBucket,
        pageConfig: record.pageConfig,
        fundingTokens: await getFundingTokens(),
      } satisfies {
        bucket: Bucket
        pageConfig: {
          compareDays: number
          defaultFundingTokenId?: string
          defaultSpendAmount: string
          defaultSlippageBps: number
        }
        fundingTokens: Array<Token>
      }
    }),

  compare: publicProcedure
    .input(
      z.object({
        id: z.string().min(1),
        range: BucketCompareRangeSchema.default('1y'),
        components: z.array(BucketComponentSchema).min(1).optional(),
      }),
    )
    .query(async ({ input }) => {
      const record = await getBucketById(input.id)
      if (!record) {
        throw createAppError({
          domain: 'BUCKET',
          reason: 'NOT_FOUND',
          debug: {
            entityId: input.id,
          },
          internalDebug: {
            entityId: input.id,
          },
        })
      }

      const bucket = record.bucket
      const baseIds = bucket.components.map((c) => c.assetId)
      const baseIdSet = new Set(baseIds)

      const override = input.components
      const customComponents = override
        ? (() => {
            const overrideIds = override.map((c) => c.assetId)
            const overrideIdSet = new Set(overrideIds)

            const duplicates =
              overrideIds.length !== overrideIdSet.size
                ? overrideIds.filter(
                    (id, idx) => overrideIds.indexOf(id) !== idx,
                  )
                : []
            if (duplicates.length > 0) {
              throw createValidationAppError({
                reason: 'FIELD_INVALID',
                userMessage: 'Custom bucket components must be unique.',
                fieldErrors: [
                  createBucketComponentsFieldError(
                    'Custom bucket components must be unique.',
                  ),
                ],
                internalDebug: {
                  input: {
                    duplicates: Array.from(new Set(duplicates)),
                  },
                },
              })
            }

            const missing = baseIds.filter((id) => !overrideIdSet.has(id))
            const extra = overrideIds.filter((id) => !baseIdSet.has(id))
            if (missing.length > 0 || extra.length > 0) {
              throw createValidationAppError({
                reason: 'FIELD_INVALID',
                userMessage:
                  'Custom bucket components must match the bucket constituents.',
                fieldErrors: [
                  createBucketComponentsFieldError(
                    'Custom bucket components must match the bucket constituents.',
                  ),
                ],
                internalDebug: {
                  input: {
                    missing,
                    extra,
                  },
                },
              })
            }

            const weightById = new Map(
              override.map((c) => [c.assetId, c.weightBps] as const),
            )
            return bucket.components.map((c) => ({
              ...c,
              weightBps: weightById.get(c.assetId) ?? c.weightBps,
            }))
          })()
        : null

      const { days, interval } = (() => {
        switch (input.range) {
          case '1d':
            return { days: 1, interval: 'hour' as const }
          case '7d':
            return { days: 7, interval: 'day' as const }
          case '1m':
            return { days: 30, interval: 'day' as const }
          case '3m':
            return { days: 90, interval: 'day' as const }
          case '1y':
            return { days: 365, interval: 'day' as const }
        }
      })()

      const res = await getBucketComparison({
        bucket: customComponents
          ? { ...bucket, components: customComponents }
          : bucket,
        days,
        interval,
      }).catch((err) => {
        rethrowMarketDataErrorAsTRPC(err)
      })
      return {
        bucketId: bucket.id,
        range: input.range,
        days: res.days,
        interval: res.interval,
        asOf: res.asOf,
        bucket: res.bucket,
        componentSeries: res.componentSeries,
        benchmarks: res.benchmarks,
      } satisfies BucketComparison
    }),
} satisfies TRPCRouterRecord
