import { z } from 'zod'

import { protectedProcedure, publicProcedure } from '../init'
import { rethrowMarketDataErrorAsTRPC } from './marketDataErrors'

import type { TRPCRouterRecord } from '@trpc/server'

import type {
  Bucket,
  InvestmentComponentSnapshot,
  InvestmentRow,
} from '@/shared/domain/types'
import type { InvestmentHoldingsSnapshot } from '@/server/services/investmentHoldings'
import { InvestmentRowSchema } from '@/shared/domain/types'
import { createAppError, createFieldError } from '@/server/lib/errors/appError'
import { daysWindowSince } from '@/server/services/feed'
import { getAppDb } from '@/server/db/appDb'
import {
  getBucketComparison,
  getBucketSeries,
  getPortfolioBenchmarks,
} from '@/server/services/marketData'
import {
  buildSerializedExitCloseRequirementsFromHoldings,
  previewExitOrderForIntentsAccount,
} from '@/server/services/orderLifecycle'
import { hydrateOrderDisplayMeta } from '@/server/services/orderLifecycle.shared'
import {
  canonicalizeWeightedAssetComponents,
  mergeDuplicateWeightedAssetComponents,
} from '@/server/services/componentAssetCanonicalization'
import { summarizeSeriesPerformance } from '@/server/services/pnl.shared'
import { computeInvestmentAccounting } from '@/server/services/investmentAccounting'
import { getInvestmentHoldings } from '@/server/services/investmentHoldings'
import { computeBucketPnLRowsFromIndexedQuotes } from '@/server/services/portfolioPnL'
import { computePortfolioSnapshot } from '@/server/services/portfolioAccounting'
import { pickNearStableFundingTokenIdForNowQuote } from '@/server/services/fundingTokens'
import { getTokenDisplayByAssetIds } from '@/server/services/tokenDisplay'
import {
  isBigQueryConfigured,
  listOneClickQuotesByRecipient,
} from '@/server/integrations/bigquery'
import { getBucketById, listBuckets } from '@/server/store/buckets'
import {
  createInvestmentForBucket,
  getInvestmentById,
  listInvestmentsByAccount,
} from '@/server/store/investments'
import {
  getActiveOrderForInvestment,
  getMockOrder,
} from '@/server/store/orders'
import { formatPct, formatUsd } from '@/shared/format'
import { DAY_MS } from '@/shared/time'

function toIsoOrEmpty(value: unknown): string {
  if (!value) return ''
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  return String(value)
}

function csvCell(value: string): string {
  const needsQuote = /[,"\n\r]/.test(value)
  if (!needsQuote) return value
  return `"${value.replaceAll('"', '""')}"`
}

function sanitizeFilenamePart(value: string): string {
  return value.replaceAll(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 80)
}

const TOTAL_WEIGHT_BPS = 10_000

const InvestmentCurrentHoldingSchema = z.object({
  assetId: z.string().min(1),
  symbol: z.string().min(1),
  icon: z.string().min(1).nullable(),
  amountFormatted: z.string().min(1),
  markPriceUsd: z.number().finite().nullable(),
  valueUsd: z.number().finite().nullable(),
})

function serializeInvestmentCurrentHoldings(
  holdingsSnapshot: InvestmentHoldingsSnapshot,
) {
  return InvestmentCurrentHoldingSchema.array().parse(
    holdingsSnapshot.holdings.map((holding) => ({
      assetId: holding.assetId,
      symbol: holding.symbol,
      icon: holding.icon ?? null,
      amountFormatted: holding.amountFormatted,
      markPriceUsd:
        typeof holding.markPriceUsd === 'number' &&
        Number.isFinite(holding.markPriceUsd)
          ? holding.markPriceUsd
          : null,
      valueUsd:
        typeof holding.valueUsd === 'number' &&
        Number.isFinite(holding.valueUsd)
          ? holding.valueUsd
          : null,
    })),
  )
}

const InvestmentSnapshotComponentInputSchema = z.object({
  assetId: z.string().min(1),
  weightBps: z.number().int().min(1).max(TOTAL_WEIGHT_BPS),
})

function createSnapshotFieldError(args: {
  reason:
    | 'SNAPSHOT_COMPONENTS_DUPLICATE'
    | 'SNAPSHOT_COMPONENTS_MISMATCH'
    | 'WEIGHTS_TOTAL_INVALID'
  message: string
}) {
  return createFieldError({
    field: 'components',
    reason: args.reason,
    message: args.message,
  })
}

async function resolveInvestmentComponentSnapshot(args: {
  bucket: Bucket
  components?: Array<{ assetId: string; weightBps: number }>
}): Promise<Array<InvestmentComponentSnapshot> | undefined> {
  const override = args.components
  if (!override) return undefined

  const [canonicalBucketComponents, canonicalOverride] = await Promise.all([
    canonicalizeWeightedAssetComponents(
      args.bucket.components.map((component) => ({
        assetId: component.assetId,
        weightBps: component.weightBps,
      })),
    ),
    canonicalizeWeightedAssetComponents(
      override.map((component) => ({
        assetId: component.assetId,
        weightBps: component.weightBps,
      })),
    ),
  ])

  const mergedBucketComponents = mergeDuplicateWeightedAssetComponents(
    canonicalBucketComponents,
  )
  const overrideIds = canonicalOverride.map((c) => c.assetId)
  const overrideIdSet = new Set(overrideIds)
  if (overrideIdSet.size !== overrideIds.length) {
    const duplicates = overrideIds.filter(
      (assetId, idx) => overrideIds.indexOf(assetId) !== idx,
    )

    throw createAppError({
      domain: 'VALIDATION',
      reason: 'SNAPSHOT_COMPONENTS_DUPLICATE',
      debug: {
        fieldErrors: [
          createSnapshotFieldError({
            reason: 'SNAPSHOT_COMPONENTS_DUPLICATE',
            message: 'Snapshot components must be unique.',
          }),
        ],
      },
      internalDebug: {
        input: {
          duplicates: Array.from(new Set(duplicates)),
        },
      },
    })
  }

  const mergedOverride =
    mergeDuplicateWeightedAssetComponents(canonicalOverride)
  const bucketIds = mergedBucketComponents.map((c) => c.assetId)
  const bucketIdSet = new Set(bucketIds)
  const missing = bucketIds.filter((id) => !overrideIdSet.has(id))
  const extra = overrideIds.filter((id) => !bucketIdSet.has(id))

  if (missing.length > 0 || extra.length > 0) {
    throw createAppError({
      domain: 'VALIDATION',
      reason: 'SNAPSHOT_COMPONENTS_MISMATCH',
      debug: {
        fieldErrors: [
          createSnapshotFieldError({
            reason: 'SNAPSHOT_COMPONENTS_MISMATCH',
            message: 'Snapshot components must match the bucket constituents.',
          }),
        ],
      },
      internalDebug: {
        input: {
          missing,
          extra,
        },
      },
    })
  }

  const totalWeightBps = mergedOverride.reduce((sum, c) => sum + c.weightBps, 0)
  if (totalWeightBps !== TOTAL_WEIGHT_BPS) {
    throw createAppError({
      domain: 'VALIDATION',
      reason: 'WEIGHTS_TOTAL_INVALID',
      debug: {
        fieldErrors: [
          createSnapshotFieldError({
            reason: 'WEIGHTS_TOTAL_INVALID',
            message: 'Snapshot weights must add up to 100%.',
          }),
        ],
      },
      internalDebug: {
        input: {
          totalWeightBps,
        },
      },
    })
  }

  const weightById = new Map(
    mergedOverride.map((c) => [c.assetId, c.weightBps]),
  )
  return bucketIds.map((assetId) => ({
    assetId,
    weightBps: weightById.get(assetId) ?? 0,
  }))
}

async function withBucketTokenMeta(bucket: Bucket): Promise<Bucket> {
  const tokenById = await getTokenDisplayByAssetIds(
    bucket.components.map((c) => c.assetId),
  )

  return {
    ...bucket,
    components: bucket.components.map((component) => {
      const token = tokenById.get(component.assetId)
      return {
        ...component,
        ...(token ? { token } : {}),
      }
    }),
  }
}

function mergeComparisonComponentsFromOrderLegs(
  legs: Array<{
    assetId: string
    weightBps: number
    token?: Bucket['components'][number]['token']
  }>,
): Array<{
  assetId: string
  weightBps: number
  token?: Bucket['components'][number]['token']
}> {
  const merged = mergeDuplicateWeightedAssetComponents(
    legs.map((leg) => ({
      assetId: leg.assetId,
      weightBps: leg.weightBps,
      token: leg.token,
    })),
  )

  return merged.map((component) => ({
    assetId: component.assetId,
    weightBps: component.weightBps,
    ...(component.token ? { token: component.token } : {}),
  }))
}

export const portfolioRouter = {
  getSnapshot: publicProcedure
    .input(z.object({ intentsAccountId: z.string().min(1) }))
    .query(async ({ input }) => {
      return await computePortfolioSnapshot({
        intentsAccountId: input.intentsAccountId,
      })
    }),

  exportHistoryCsv: publicProcedure
    .input(
      z.object({
        intentsAccountId: z.string().min(1),
        limit: z.number().int().min(1).max(50_000).default(10_000),
      }),
    )
    .mutation(async ({ input }) => {
      const db = getAppDb()
      const rows = await db
        .selectFrom('v2_ledger_transactions as tx')
        .innerJoin('v2_ledger_entries as e', 'e.ledger_transaction_id', 'tx.id')
        .select([
          'tx.occurred_at',
          'tx.source',
          'tx.source_ref',
          'tx.order_id',
          'tx.intent_hash',
          'tx.tx_hash',
          'tx.block_height',
          'tx.block_timestamp',
          'tx.is_provisional',
          'tx.created_at as transaction_created_at',
          'e.ledger_transaction_id',
          'e.token_id',
          'e.delta_base',
          'e.delta_usd',
          'e.created_at as entry_created_at',
        ])
        .where('tx.user_id', '=', input.intentsAccountId)
        .orderBy('tx.occurred_at', 'desc')
        .orderBy('e.ledger_transaction_id', 'desc')
        .orderBy('e.token_id', 'asc')
        .limit(input.limit)
        .execute()

      const header = [
        'occurred_at',
        'source',
        'source_ref',
        'transaction_id',
        'order_id',
        'intent_hash',
        'tx_hash',
        'block_height',
        'block_timestamp',
        'is_provisional',
        'token_id',
        'delta_base',
        'delta_usd',
        'transaction_created_at',
        'entry_created_at',
      ]

      const lines = [header.join(',')]

      for (const row of rows) {
        const fields = [
          csvCell(toIsoOrEmpty(row.occurred_at)),
          csvCell(toIsoOrEmpty(row.source)),
          csvCell(toIsoOrEmpty(row.source_ref)),
          csvCell(toIsoOrEmpty(row.ledger_transaction_id)),
          csvCell(toIsoOrEmpty(row.order_id)),
          csvCell(toIsoOrEmpty(row.intent_hash)),
          csvCell(toIsoOrEmpty(row.tx_hash)),
          csvCell(toIsoOrEmpty(row.block_height)),
          csvCell(toIsoOrEmpty(row.block_timestamp)),
          csvCell(toIsoOrEmpty(row.is_provisional)),
          csvCell(toIsoOrEmpty(row.token_id)),
          csvCell(toIsoOrEmpty(row.delta_base)),
          csvCell(toIsoOrEmpty(row.delta_usd)),
          csvCell(toIsoOrEmpty(row.transaction_created_at)),
          csvCell(toIsoOrEmpty(row.entry_created_at)),
        ]
        lines.push(fields.join(','))
      }

      const today = new Date().toISOString().slice(0, 10)
      const filename = `bucket_history_${sanitizeFilenamePart(
        input.intentsAccountId,
      )}_${today}.csv`

      return { filename, csv: `${lines.join('\n')}\n` }
    }),

  getBenchmarks: publicProcedure
    .input(
      z
        .object({
          days: z.number().int().positive().optional(),
          interval: z.enum(['day', 'hour']).optional(),
        })
        .optional(),
    )
    .query(({ input }) => {
      const days = Math.max(1, Math.min(365, Math.trunc(input?.days ?? 365)))
      const interval = input?.interval === 'hour' ? 'hour' : 'day'
      return getPortfolioBenchmarks({ days, interval }).catch((err) => {
        rethrowMarketDataErrorAsTRPC(err)
      })
    }),

  createInvestment: protectedProcedure
    .input(
      z.object({
        bucketId: z.string().min(1),
        components: z
          .array(InvestmentSnapshotComponentInputSchema)
          .min(1)
          .optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const bucketRecord = await getBucketById(input.bucketId)
      if (!bucketRecord) {
        throw createAppError({
          domain: 'BUCKET',
          reason: 'NOT_FOUND',
          debug: {
            entityId: input.bucketId,
          },
          internalDebug: {
            entityId: input.bucketId,
          },
        })
      }

      const componentsSnapshot = await resolveInvestmentComponentSnapshot({
        bucket: bucketRecord.bucket,
        components: input.components,
      })

      const investment = await createInvestmentForBucket({
        intentsAccountId: ctx.session.intentsUserId,
        bucketId: input.bucketId,
        componentsSnapshot,
      })

      return { investmentId: investment.id }
    }),

  listInvestments: publicProcedure
    .input(
      z.object({
        intentsAccountId: z.string().min(1),
        limit: z.number().int().min(1).max(50).default(25),
      }),
    )
    .query(async ({ input }) => {
      const investments = await listInvestmentsByAccount({
        intentsAccountId: input.intentsAccountId,
        limit: input.limit,
      })
      if (investments.length === 0) return []

      const [buckets, accountingSnapshot] = await Promise.all([
        listBuckets(),
        computeInvestmentAccounting({ investments }),
      ])
      const baseBucketById = new Map(
        buckets.map((bucket) => [bucket.id, bucket]),
      )

      const rows: Array<InvestmentRow> = investments.map((investment) => {
        const baseBucket = baseBucketById.get(investment.bucketId)
        const bucketName = baseBucket?.name ?? investment.bucketId
        const accounting = accountingSnapshot.byInvestmentId.get(investment.id)

        return {
          investmentId: investment.id,
          bucketId: investment.bucketId,
          bucketName,
          status: investment.status,
          createdAt: investment.createdAt,
          openAt: investment.openAt,
          closeAt: investment.closeAt,
          investedUsd: formatUsd(accounting?.investedUsd ?? 0),
          valueUsd: formatUsd(accounting?.currentValueUsd ?? 0),
          pnlUsd: formatUsd(accounting?.pnlUsd ?? 0),
          pnlPct: formatPct(accounting?.pnlPct ?? 0),
        }
      })

      return InvestmentRowSchema.array().parse(rows)
    }),

  getInvestmentPage: publicProcedure
    .input(z.object({ investmentId: z.string().min(1) }))
    .query(async ({ input }) => {
      const investment = await getInvestmentById(input.investmentId)
      if (!investment) return null

      const bucketRecord = await getBucketById(investment.bucketId, {
        bucketVersion: investment.bucketVersion,
      })
      if (!bucketRecord) return null

      const openOrder = investment.openOrderId
        ? await getMockOrder(investment.openOrderId)
        : null
      const closeOrder = investment.closeOrderId
        ? await getMockOrder(investment.closeOrderId)
        : null
      const activeOrder = await getActiveOrderForInvestment({
        investmentId: investment.id,
      })

      const openOrderWithMeta = openOrder
        ? await hydrateOrderDisplayMeta(openOrder)
        : undefined
      const closeOrderWithMeta = closeOrder
        ? await hydrateOrderDisplayMeta(closeOrder)
        : undefined
      const activeOrderWithMeta = activeOrder
        ? await hydrateOrderDisplayMeta(activeOrder)
        : undefined

      const bucketName = bucketRecord.bucket.name
      const bucketComponents =
        investment.componentsSnapshot ?? bucketRecord.bucket.components
      const displayBucket = await withBucketTokenMeta({
        ...bucketRecord.bucket,
        components: bucketComponents.map((component) => ({
          assetId: component.assetId,
          weightBps: component.weightBps,
        })),
      })
      const accountingSnapshot = await computeInvestmentAccounting({
        investments: [investment],
      })
      const accounting = accountingSnapshot.byInvestmentId.get(investment.id)
      const accountingAsOf = accountingSnapshot.asOf

      if (investment.status === 'OPEN') {
        return {
          investment,
          bucketName,
          bucketId: investment.bucketId,
          pageConfig: bucketRecord.pageConfig,
          bucket: displayBucket,
          currentHoldings: [],
          activeOrder: activeOrderWithMeta,
          closeRequirements: null,
          asOf: accountingAsOf,
          investedUsd: formatUsd(accounting?.investedUsd ?? 0),
          valueUsd: formatUsd(accounting?.currentValueUsd ?? 0),
          pnlUsd: formatUsd(accounting?.pnlUsd ?? 0),
          pnlPct: formatPct(accounting?.pnlPct ?? 0),
        }
      }

      const runningOrder = openOrderWithMeta
      if (!runningOrder) {
        return {
          investment,
          bucketName,
          bucketId: investment.bucketId,
          pageConfig: bucketRecord.pageConfig,
          bucket: displayBucket,
          currentHoldings: [],
          openOrder: undefined,
          closeOrder: closeOrderWithMeta,
          activeOrder: activeOrderWithMeta,
          closeRequirements: null,
          asOf: accountingAsOf,
          investedUsd: formatUsd(accounting?.investedUsd ?? 0),
          valueUsd: formatUsd(accounting?.currentValueUsd ?? 0),
          pnlUsd: formatUsd(accounting?.pnlUsd ?? 0),
          pnlPct: formatPct(accounting?.pnlPct ?? 0),
          lifecycle: null,
          performance: null,
          comparison: null,
        }
      }

      const openAt =
        investment.openAt ??
        runningOrder.openSettledAt ??
        runningOrder.createdAt
      const closeAt = investment.closeAt ?? null
      const performanceEndAt = closeAt ?? accountingAsOf
      const holdingsSnapshot = await getInvestmentHoldings({
        investmentId: investment.id,
      })
      const closeRequirements =
        buildSerializedExitCloseRequirementsFromHoldings(holdingsSnapshot)

      const comparisonInterval =
        performanceEndAt.getTime() - openAt.getTime() < DAY_MS ? 'hour' : 'day'
      const comparisonComponents = mergeComparisonComponentsFromOrderLegs(
        runningOrder.quote.legs.map((leg) => ({
          assetId: leg.assetId,
          weightBps: leg.weightBps,
          token: leg.token,
        })),
      )
      const comparison = await getBucketComparison({
        bucket: {
          ...bucketRecord.bucket,
          components: comparisonComponents,
        },
        days: daysWindowSince(openAt, performanceEndAt.getTime()),
        interval: comparisonInterval,
      }).catch((err) => {
        rethrowMarketDataErrorAsTRPC(err)
      })

      const chartPerformance =
        summarizeSeriesPerformance({
          series: comparison.bucket,
          startAt: openAt,
          endAt: performanceEndAt,
          interval: comparison.interval,
        }) ??
        summarizeSeriesPerformance({
          series: comparison.bucket,
          startAt: openAt,
          endAt: performanceEndAt,
          interval: comparison.interval,
        })
      const accountingReturnPct = (accounting?.pnlPct ?? 0) / 100
      const performance =
        chartPerformance !== null
          ? {
              ...chartPerformance,
              returnPct: accountingReturnPct,
            }
          : {
              startAt: openAt,
              startValueUsd: accounting?.investedUsd ?? 0,
              endAt: performanceEndAt,
              endValueUsd: accounting?.currentValueUsd ?? 0,
              returnPct: accountingReturnPct,
            }

      return {
        investment,
        bucketName,
        bucketId: investment.bucketId,
        pageConfig: bucketRecord.pageConfig,
        bucket: displayBucket,
        currentHoldings: serializeInvestmentCurrentHoldings(holdingsSnapshot),
        openOrder: runningOrder,
        closeOrder: closeOrderWithMeta,
        activeOrder: activeOrderWithMeta,
        closeRequirements,
        asOf: accountingAsOf,
        investedUsd: formatUsd(accounting?.investedUsd ?? 0),
        valueUsd: formatUsd(accounting?.currentValueUsd ?? 0),
        pnlUsd: formatUsd(accounting?.pnlUsd ?? 0),
        pnlPct: formatPct(accounting?.pnlPct ?? 0),
        lifecycle: {
          openAt,
          closeAt,
          open: {
            intentHash:
              investment.openIntentHash ?? runningOrder.openIntentHash ?? null,
            txHash: investment.openTxHash ?? runningOrder.openTxHash ?? null,
            blockHeight:
              investment.openBlockHeight ??
              runningOrder.openBlockHeight ??
              null,
            blockTimestamp:
              investment.openBlockTimestamp ??
              runningOrder.openBlockTimestamp ??
              null,
          },
          close: {
            intentHash:
              investment.closeIntentHash ??
              closeOrderWithMeta?.openIntentHash ??
              null,
            txHash:
              investment.closeTxHash ?? closeOrderWithMeta?.openTxHash ?? null,
            blockHeight:
              investment.closeBlockHeight ??
              closeOrderWithMeta?.openBlockHeight ??
              null,
            blockTimestamp:
              investment.closeBlockTimestamp ??
              closeOrderWithMeta?.openBlockTimestamp ??
              null,
          },
          legs: runningOrder.swapLegs.map((leg, legIndex) => ({
            legIndex,
            status: leg.status,
            intentHashes: leg.swapDetails?.intentHashes ?? [],
            nearTxHashes: leg.swapDetails?.nearTxHashes ?? [],
            originTxHashes:
              leg.swapDetails?.originChainTxHashes?.map((tx) => tx.hash) ?? [],
            destinationTxHashes:
              leg.swapDetails?.destinationChainTxHashes?.map((tx) => tx.hash) ??
              [],
          })),
        },
        performance,
        comparison: {
          bucketId: investment.bucketId,
          range: '1y',
          days: comparison.days,
          interval: comparison.interval,
          asOf: comparison.asOf,
          bucket: comparison.bucket,
          componentSeries: comparison.componentSeries,
          benchmarks: comparison.benchmarks,
        },
      }
    }),

  getInvestmentNowQuote: publicProcedure
    .input(z.object({ investmentId: z.string().min(1) }))
    .query(async ({ input }) => {
      const investment = await getInvestmentById(input.investmentId)
      if (!investment) return null
      if (investment.status !== 'RUNNING') return null
      if (!investment.openOrderId) return null

      const activeOrder = await getActiveOrderForInvestment({
        investmentId: investment.id,
      })
      if (activeOrder) return null

      const openOrder = await getMockOrder(investment.openOrderId)
      if (!openOrder || openOrder.status !== 'SUCCESS') return null

      const exitToTokenId = await pickNearStableFundingTokenIdForNowQuote()
      if (!exitToTokenId) return null

      try {
        const nowQuote = await previewExitOrderForIntentsAccount({
          investmentId: investment.id,
          exitToTokenId,
          slippageBps: 50,
          intentsAccountId: investment.intentsAccountId,
          dry: true,
        })
        return {
          exitToTokenId,
          quotePreview: nowQuote.quotePreview,
          skippedLegs: nowQuote.skippedLegs,
          skippedLegCount: nowQuote.skippedLegCount,
          quotedAt: new Date(),
        }
      } catch {
        return null
      }
    }),

  getBucketPnL: publicProcedure
    .input(z.object({ intentsAccountId: z.string().min(1) }))
    .query(async ({ input }) => {
      if (!isBigQueryConfigured()) return []

      const quotes = await listOneClickQuotesByRecipient({
        recipient: input.intentsAccountId,
        since: new Date(Date.now() - 365 * 24 * 60 * 60 * 1000),
      })

      const indexedQuotes = quotes
        .filter((q) =>
          Boolean(q.destinationAsset && q.timestamp && q.actualAmountInUsd),
        )
        .map((q) => ({
          destinationAssetId: q.destinationAsset ?? '',
          timestamp: q.timestamp ?? new Date(0),
          amountInUsd: q.actualAmountInUsd ?? 0,
        }))

      return await computeBucketPnLRowsFromIndexedQuotes({
        buckets: await listBuckets(),
        quotes: indexedQuotes,
        getBucketSeries,
      })
    }),
} satisfies TRPCRouterRecord
