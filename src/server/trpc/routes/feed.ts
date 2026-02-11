import { z } from 'zod'

import { publicProcedure } from '../init'

import type { TRPCRouterRecord } from '@trpc/server'
import type { Basket, FeedItem } from '@/shared/domain/types'

import { listBaskets } from '@/server/store/baskets'
import { listMockOrders } from '@/server/store/orders'
import { getBasketSeries } from '@/server/services/marketData'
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
      const orders = await listMockOrders({
        accountId: input.accountId,
        limit: input.limit,
      })

      const baskets = await listBaskets()
      const baseBasketById = new Map(baskets.map((b) => [b.id, b] as const))
      const fundingTokenIds = Array.from(
        new Set(orders.map((order) => order.quote.fundingTokenId)),
      )
      const fundingTokenById = await getTokenDisplayByAssetIds(fundingTokenIds)

      const items = await Promise.all(
        orders.map(async (order) => {
          const baseBasket = baseBasketById.get(order.basketId)

          const basket: Basket = {
            id: order.basketId,
            name: baseBasket?.name ?? order.basketId,
            description: baseBasket?.description ?? 'User bucket',
            riskTag: baseBasket?.riskTag ?? 'custom',
            benchmarkIds: baseBasket?.benchmarkIds ?? ['bitcoin', 'sp500'],
            components: order.quote.legs.map((l) => ({
              assetId: l.assetId,
              weightBps: l.weightBps,
            })),
          }

          const days = daysWindowSince(order.createdAt)

          let performance: FeedItem['performance'] = null
          try {
            const series = await getBasketSeries({ basket, days })
            performance = summarizePerformanceFromSeries({
              series,
              startAt: order.createdAt,
            })
          } catch {
            performance = null
          }

          return {
            id: order.id,
            type: 'BASKET_ORDER',
            createdAt: order.createdAt,
            actorAccountId: order.intentsAccountId,
            basketId: order.basketId,
            basketName: basket.name,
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
