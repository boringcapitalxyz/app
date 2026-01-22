import { TRPCError } from '@trpc/server'
import { z } from 'zod'

import { publicProcedure } from '../init'

import type { TRPCRouterRecord } from '@trpc/server'

import type { Basket, BasketComparison, Token } from '@/shared/domain/types'
import { BasketComponentSchema } from '@/shared/domain/types'
import { mockBaskets } from '@/server/mocks/catalog'
import { getBasketComparison } from '@/server/services/marketData'
import { getFundingTokens } from '@/server/services/fundingTokens'

export const basketsRouter = {
  list: publicProcedure.query(() => {
    return mockBaskets
  }),

  get: publicProcedure
    .input(z.object({ id: z.string().min(1) }))
    .query(async ({ input }) => {
      const basket = mockBaskets.find((b) => b.id === input.id)
      if (!basket) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Basket not found' })
      }

      return {
        basket,
        fundingTokens: await getFundingTokens(),
      } satisfies { basket: Basket; fundingTokens: Array<Token> }
    }),

  compare: publicProcedure
    .input(
      z.object({
        id: z.string().min(1),
        days: z.number().int().min(1).max(365).default(365),
        components: z.array(BasketComponentSchema).min(1).optional(),
      }),
    )
    .query(async ({ input }) => {
      const basket = mockBaskets.find((b) => b.id === input.id)
      if (!basket) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Basket not found' })
      }

      const baseIds = basket.components.map((c) => c.assetId)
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
              throw new TRPCError({
                code: 'BAD_REQUEST',
                message: `Duplicate components: ${Array.from(
                  new Set(duplicates),
                ).join(', ')}`,
              })
            }

            const missing = baseIds.filter((id) => !overrideIdSet.has(id))
            const extra = overrideIds.filter((id) => !baseIdSet.has(id))
            if (missing.length > 0 || extra.length > 0) {
              throw new TRPCError({
                code: 'BAD_REQUEST',
                message: `Custom components must match basket constituents. Missing: ${
                  missing.join(', ') || 'none'
                }, extra: ${extra.join(', ') || 'none'}`,
              })
            }

            const weightById = new Map(
              override.map((c) => [c.assetId, c.weightBps] as const),
            )
            return basket.components.map((c) => ({
              ...c,
              weightBps: weightById.get(c.assetId) ?? c.weightBps,
            }))
          })()
        : null

      const res = await getBasketComparison({
        basket: customComponents
          ? { ...basket, components: customComponents }
          : basket,
        days: input.days,
      })
      return {
        basketId: basket.id,
        days: res.days,
        basket: res.basket,
        componentSeries: res.componentSeries,
        benchmarks: res.benchmarks,
      } satisfies BasketComparison
    }),
} satisfies TRPCRouterRecord
