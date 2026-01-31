import { z } from 'zod'

import { publicProcedure } from '../init'

import type { TRPCRouterRecord } from '@trpc/server'

import {
  getBasketSeries,
  getPortfolioBenchmarks,
} from '@/server/services/marketData'
import { computeBasketPnLRows } from '@/server/services/portfolioPnL'
import { getIntentsBalances } from '@/server/services/wallet'
import { mockBaskets } from '@/server/mocks/catalog'
import { getMockHoldings, getMockPnL } from '@/server/mocks/portfolio'
import { listMockOrders } from '@/server/store/orders'

export const portfolioRouter = {
  getHoldings: publicProcedure.query(() => getMockHoldings()),
  getPnL: publicProcedure.query(() => getMockPnL()),
  getBenchmarks: publicProcedure.query(() => getPortfolioBenchmarks()),
  getBasketPnL: publicProcedure
    .input(z.object({ intentsAccountId: z.string().min(1) }))
    .query(async ({ input }) => {
      const orders = await listMockOrders({
        accountId: input.intentsAccountId,
        limit: 500,
      })

      const basketNameById = new Map(
        mockBaskets.map((b) => [b.id, b.name] as const),
      )

      return await computeBasketPnLRows({
        intentsAccountId: input.intentsAccountId,
        orders,
        basketNameById,
        getBasketSeries,
        getIntentsBalances,
      })
    }),
} satisfies TRPCRouterRecord
