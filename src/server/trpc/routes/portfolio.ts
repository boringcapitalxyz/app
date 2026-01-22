import { publicProcedure } from '../init'

import type { TRPCRouterRecord } from '@trpc/server'

import { getMockHoldings, getMockPnL } from '@/server/mocks/portfolio'
import { getPortfolioBenchmarks } from '@/server/services/marketData'

export const portfolioRouter = {
  getHoldings: publicProcedure.query(() => getMockHoldings()),
  getPnL: publicProcedure.query(() => getMockPnL()),
  getBenchmarks: publicProcedure.query(() => getPortfolioBenchmarks()),
} satisfies TRPCRouterRecord
