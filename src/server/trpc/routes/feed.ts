import { z } from 'zod'

import { publicProcedure } from '../init'

import type { TRPCRouterRecord } from '@trpc/server'
import type { Bucket, FeedItem } from '@/shared/domain/types'

import { listBuckets } from '@/server/store/buckets'
import { listOrdersWithActorIdentity } from '@/server/store/orders'
import { getBucketSeries } from '@/server/services/marketData'
import { getTokenDisplayByAssetIds } from '@/server/services/tokenDisplay'
import {
  daysWindowSince,
  summarizePerformanceFromSeries,
} from '@/server/services/feed'

export const feedRouter = {
  list: publicProcedure
    .input(
      z.object({
        accountId: z.string().min(1).optional(),
        limit: z.number().int().min(1).max(50).default(25),
      }),
    )
    .query(async ({ input }) => {
      const ordersWithIdentity = await listOrdersWithActorIdentity({
        accountId: input.accountId,
        limit: input.limit,
      })
      const orders = ordersWithIdentity.map((entry) => entry.order)

      const buckets = await listBuckets()
      const baseBucketById = new Map(buckets.map((b) => [b.id, b] as const))
      const fundingTokenIds = Array.from(
        new Set(orders.map((order) => order.quote.fundingTokenId)),
      )
      const fundingTokenById = await getTokenDisplayByAssetIds(fundingTokenIds)

      const items = await Promise.all(
        ordersWithIdentity.map(async (entry) => {
          const order = entry.order
          const baseBucket = baseBucketById.get(order.bucketId)

          const bucket: Bucket = {
            id: order.bucketId,
            name: baseBucket?.name ?? order.bucketId,
            description: baseBucket?.description ?? 'User bucket',
            riskTag: baseBucket?.riskTag ?? 'custom',
            benchmarkIds: baseBucket?.benchmarkIds ?? ['bitcoin', 'sp500'],
            components: order.quote.legs.map((l) => ({
              assetId: l.assetId,
              weightBps: l.weightBps,
            })),
          }

          const days = daysWindowSince(order.createdAt)

          let performance: FeedItem['performance'] = null
          try {
            const series = await getBucketSeries({ bucket, days })
            performance = summarizePerformanceFromSeries({
              series,
              startAt: order.createdAt,
            })
          } catch {
            performance = null
          }

          return {
            id: order.id,
            type: 'BUCKET_ORDER',
            createdAt: order.createdAt,
            actorAccountId: order.intentsAccountId,
            actorChainType: entry.actorChainType,
            actorAddress: entry.actorAddress,
            bucketId: order.bucketId,
            bucketName: bucket.name,
            orderId: order.id,
            orderKind: order.quote.kind,
            orderSpendAmount: order.quote.spendAmount,
            orderFundingTokenId: order.quote.fundingTokenId,
            orderFundingTokenSymbol:
              fundingTokenById.get(order.quote.fundingTokenId)?.symbol ??
              order.quote.fundingTokenId,
            orderStatus: order.status,
            performance,
          } satisfies FeedItem
        }),
      )

      return items
    }),
} satisfies TRPCRouterRecord
