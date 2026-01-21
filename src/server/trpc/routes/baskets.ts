import { TRPCError } from '@trpc/server'
import { z } from 'zod'

import type { TRPCRouterRecord } from '@trpc/server'
import type { Basket, BasketComparison, Token } from '@/shared/domain/types'

import { publicProcedure } from '../init'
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
      }),
    )
    .query(async ({ input }) => {
      const basket = mockBaskets.find((b) => b.id === input.id)
      if (!basket) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Basket not found' })
      }

      const res = await getBasketComparison({ basket, days: input.days })
      return {
        basketId: basket.id,
        days: res.days,
        basket: res.basket,
        benchmarks: res.benchmarks,
      } satisfies BasketComparison
    }),
} satisfies TRPCRouterRecord
