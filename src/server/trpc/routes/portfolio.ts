import { z } from 'zod'

import { publicProcedure } from '../init'

import type { TRPCRouterRecord } from '@trpc/server'

import {
  daysWindowSince,
  summarizePerformanceFromSeries,
} from '@/server/services/feed'
import {
  getBasketComparison,
  getBasketSeries,
  getPortfolioBenchmarks,
} from '@/server/services/marketData'
import { computeBasketPnLRowsFromIndexedQuotes } from '@/server/services/portfolioPnL'
import {
  isBigQueryConfigured,
  listOneClickQuotesByRecipient,
} from '@/server/integrations/bigquery'
import { listBaskets } from '@/server/store/baskets'
import { getMockOrder, listMockOrders } from '@/server/store/orders'
import { getMockHoldings, getMockPnL } from '@/server/mocks/portfolio'

function parseUsd(raw: string | undefined): number {
  if (!raw) return 0
  const n = Number(raw)
  if (!Number.isFinite(n)) return 0
  return n
}

function formatUsd(amount: number): string {
  if (!Number.isFinite(amount)) return '0.00'
  return amount.toFixed(2)
}

function formatPct(pct: number): string {
  if (!Number.isFinite(pct)) return '0.00'
  return pct.toFixed(2)
}

export const portfolioRouter = {
  getHoldings: publicProcedure.query(() => getMockHoldings()),
  getPnL: publicProcedure.query(() => getMockPnL()),
  getBenchmarks: publicProcedure.query(() => getPortfolioBenchmarks()),
  listInvestments: publicProcedure
    .input(
      z.object({
        intentsAccountId: z.string().min(1),
        limit: z.number().int().min(1).max(50).default(25),
      }),
    )
    .query(async ({ input }) => {
      const successOrders = await listMockOrders({
        accountId: input.intentsAccountId,
        limit: input.limit,
        statuses: ['SUCCESS'],
      })

      if (successOrders.length === 0) return []

      const baskets = await listBaskets()
      const baseBasketById = new Map(baskets.map((b) => [b.id, b] as const))

      return await Promise.all(
        successOrders.map(async (order) => {
          const baseBasket = baseBasketById.get(order.basketId)

          const snapshotBasket = {
            id: order.basketId,
            name: baseBasket?.name ?? order.basketId,
            description: baseBasket?.description ?? 'User basket',
            riskTag: baseBasket?.riskTag ?? 'custom',
            benchmarkIds: baseBasket?.benchmarkIds ?? [
              'bitcoin',
              'sp500',
              'gold',
            ],
            components: order.quote.legs.map((l) => ({
              assetId: l.assetId,
              weightBps: l.weightBps,
            })),
          }

          const investedUsd = order.quote.legs.reduce(
            (sum, leg) => sum + parseUsd(leg.spendAmountUsd),
            0,
          )

          const days = daysWindowSince(order.createdAt)
          let performance = null
          try {
            const series = await getBasketSeries({
              basket: snapshotBasket,
              days,
            })
            performance = summarizePerformanceFromSeries({
              series,
              startAt: order.createdAt,
            })
          } catch {
            performance = null
          }

          const returnPct = performance?.returnPct ?? 0
          const valueUsd = investedUsd * (1 + returnPct)
          const pnlUsd = valueUsd - investedUsd
          const pnlPct = investedUsd > 0 ? (pnlUsd / investedUsd) * 100 : 0

          return {
            orderId: order.id,
            basketId: order.basketId,
            basketName: snapshotBasket.name,
            boughtAt: order.createdAt,
            investedUsd: formatUsd(investedUsd),
            valueUsd: formatUsd(valueUsd),
            pnlUsd: formatUsd(pnlUsd),
            pnlPct: formatPct(pnlPct),
            performance,
          }
        }),
      )
    }),
  getInvestmentPerformance: publicProcedure
    .input(z.object({ orderId: z.string().min(1) }))
    .query(async ({ input }) => {
      const order = await getMockOrder(input.orderId)
      if (!order) {
        return null
      }

      if (order.status !== 'SUCCESS') {
        return {
          order,
          basketName: order.basketId,
          investedUsd: formatUsd(
            order.quote.legs.reduce(
              (sum, leg) => sum + parseUsd(leg.spendAmountUsd),
              0,
            ),
          ),
          performance: null,
          comparison: null,
        }
      }

      const baskets = await listBaskets()
      const baseBasketById = new Map(baskets.map((b) => [b.id, b] as const))
      const baseBasket = baseBasketById.get(order.basketId)

      const snapshotBasket = {
        id: order.basketId,
        name: baseBasket?.name ?? order.basketId,
        description: baseBasket?.description ?? 'User basket',
        riskTag: baseBasket?.riskTag ?? 'custom',
        benchmarkIds: baseBasket?.benchmarkIds ?? ['bitcoin', 'sp500', 'gold'],
        components: order.quote.legs.map((l) => ({
          assetId: l.assetId,
          weightBps: l.weightBps,
        })),
      }

      const investedUsd = order.quote.legs.reduce(
        (sum, leg) => sum + parseUsd(leg.spendAmountUsd),
        0,
      )

      const days = daysWindowSince(order.createdAt)
      const comparison = await getBasketComparison({
        basket: snapshotBasket,
        days,
        interval: 'day',
      })

      const performance = summarizePerformanceFromSeries({
        series: comparison.basket,
        startAt: order.createdAt,
      })

      return {
        order,
        basketName: snapshotBasket.name,
        investedUsd: formatUsd(investedUsd),
        performance,
        comparison: {
          basketId: order.basketId,
          range: '1y',
          days: comparison.days,
          interval: comparison.interval,
          basket: comparison.basket,
          componentSeries: comparison.componentSeries,
          benchmarks: comparison.benchmarks,
        },
      }
    }),
  getBasketPnL: publicProcedure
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

      return await computeBasketPnLRowsFromIndexedQuotes({
        baskets: await listBaskets(),
        quotes: indexedQuotes,
        getBasketSeries,
      })
    }),
} satisfies TRPCRouterRecord
