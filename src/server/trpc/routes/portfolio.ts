import { z } from 'zod'

import { publicProcedure } from '../init'

import type { TRPCRouterRecord } from '@trpc/server'

import {
  daysWindowSince,
  summarizePerformanceFromSeries,
} from '@/server/services/feed'
import { getAppDb } from '@/server/db/appDb'
import {
  getBasketComparison,
  getBasketSeries,
  getPortfolioBenchmarks,
} from '@/server/services/marketData'
import { computeBasketPnLRowsFromIndexedQuotes } from '@/server/services/portfolioPnL'
import { filterActiveInvestmentOrdersFromSuccessOrders } from '@/server/services/portfolioInvestments'
import { computePortfolioSnapshot } from '@/server/services/portfolioAccounting'
import { syncPortfolioLedger } from '@/server/services/portfolioLedgerSync'
import {
  isBigQueryConfigured,
  listOneClickQuotesByRecipient,
} from '@/server/integrations/bigquery'
import { listBaskets } from '@/server/store/baskets'
import { getMockOrder, listMockOrders } from '@/server/store/orders'
import { formatPct, formatUsd, parseUsd } from '@/shared/format'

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

export const portfolioRouter = {
  getSnapshot: publicProcedure
    .input(z.object({ intentsAccountId: z.string().min(1) }))
    .query(async ({ input }) => {
      await syncPortfolioLedger({
        intentsAccountId: input.intentsAccountId,
        maxRows: 10_000,
      })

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
      await syncPortfolioLedger({
        intentsAccountId: input.intentsAccountId,
        maxRows: 10_000,
      })

      const db = getAppDb()
      const rows = await db
        .selectFrom('ledger_entries')
        .select([
          'event_type',
          'event_id',
          'intent_hash',
          'token_id',
          'delta_base',
          'usd_value_signed',
          'usd_value_abs',
          'block_timestamp',
          'tx_id',
          'receipt_id',
        ])
        .where('user_id', '=', input.intentsAccountId)
        .orderBy('block_timestamp', 'desc')
        .limit(input.limit)
        .execute()

      const header = [
        'block_timestamp',
        'event_type',
        'event_id',
        'intent_hash',
        'token_id',
        'delta_base',
        'usd_value_signed',
        'usd_value_abs',
        'tx_id',
        'receipt_id',
      ]

      const lines = [header.join(',')]

      for (const row of rows) {
        const fields = [
          csvCell(toIsoOrEmpty(row.block_timestamp)),
          csvCell(toIsoOrEmpty(row.event_type)),
          csvCell(toIsoOrEmpty(row.event_id)),
          csvCell(toIsoOrEmpty(row.intent_hash)),
          csvCell(toIsoOrEmpty(row.token_id)),
          csvCell(toIsoOrEmpty(row.delta_base)),
          csvCell(toIsoOrEmpty(row.usd_value_signed)),
          csvCell(toIsoOrEmpty(row.usd_value_abs)),
          csvCell(toIsoOrEmpty(row.tx_id)),
          csvCell(toIsoOrEmpty(row.receipt_id)),
        ]
        lines.push(fields.join(','))
      }

      const today = new Date().toISOString().slice(0, 10)
      const filename = `bucket_history_${sanitizeFilenamePart(
        input.intentsAccountId,
      )}_${today}.csv`

      return { filename, csv: `${lines.join('\n')}\n` }
    }),
  getBenchmarks: publicProcedure.query(() => getPortfolioBenchmarks()),
  listInvestments: publicProcedure
    .input(
      z.object({
        intentsAccountId: z.string().min(1),
        limit: z.number().int().min(1).max(50).default(25),
      }),
    )
    .query(async ({ input }) => {
      const scanLimit = Math.min(
        200,
        Math.max(input.limit * 5, input.limit + 25),
      )

      const successOrders = await listMockOrders({
        accountId: input.intentsAccountId,
        limit: scanLimit,
        statuses: ['SUCCESS'],
      })

      if (successOrders.length === 0) return []

      const activeInvestmentOrders =
        filterActiveInvestmentOrdersFromSuccessOrders(successOrders)

      if (activeInvestmentOrders.length === 0) return []

      const limitedInvestmentOrders = activeInvestmentOrders.slice(
        0,
        input.limit,
      )

      const baskets = await listBaskets()
      const baseBasketById = new Map(baskets.map((b) => [b.id, b] as const))

      return await Promise.all(
        limitedInvestmentOrders.map(async (order) => {
          const baseBasket = baseBasketById.get(order.basketId)

          const snapshotBasket = {
            id: order.basketId,
            name: baseBasket?.name ?? order.basketId,
            description: baseBasket?.description ?? 'User bucket',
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
        description: baseBasket?.description ?? 'User bucket',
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
