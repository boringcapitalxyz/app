import { z } from 'zod'

import { publicProcedure } from '../init'

import type { TRPCRouterRecord } from '@trpc/server'

import {
  getBasketSeries,
  getPortfolioBenchmarks,
} from '@/server/services/marketData'
import { computeBasketPnLRowsFromIndexedQuotes } from '@/server/services/portfolioPnL'
import { listOneClickQuotesByRecipient } from '@/server/integrations/bigquery'
import { mockBaskets } from '@/server/mocks/catalog'
import { getMockHoldings, getMockPnL } from '@/server/mocks/portfolio'

export const portfolioRouter = {
  getHoldings: publicProcedure.query(() => getMockHoldings()),
  getPnL: publicProcedure.query(() => getMockPnL()),
  getBenchmarks: publicProcedure.query(() => getPortfolioBenchmarks()),
  getBasketPnL: publicProcedure
    .input(z.object({ intentsAccountId: z.string().min(1) }))
    .query(async ({ input }) => {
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

      return await computeBasketPnLRowsFromIndexedQuotes({
        baskets: mockBaskets,
        quotes: indexedQuotes,
        getBasketSeries,
      })
    }),
} satisfies TRPCRouterRecord
