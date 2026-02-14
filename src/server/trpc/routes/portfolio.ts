import { z } from 'zod'

import { publicProcedure } from '../init'

import type { TRPCRouterRecord } from '@trpc/server'

import type { BasketPerformanceSummary, Order } from '@/shared/domain/types'
import { InvestmentRowSchema } from '@/shared/domain/types'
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
import { hydrateOrderDisplayMeta } from '@/server/services/orderLifecycle.shared'
import { computeBasketPnLRowsFromIndexedQuotes } from '@/server/services/portfolioPnL'
import { computePortfolioSnapshot } from '@/server/services/portfolioAccounting'
import { syncPortfolioLedger } from '@/server/services/portfolioLedgerSync'
import {
  isBigQueryConfigured,
  listOneClickQuotesByRecipient,
} from '@/server/integrations/bigquery'
import { listBaskets } from '@/server/store/baskets'
import { getMockOrder, listMockOrders } from '@/server/store/orders'
import { formatPct, formatUsd, formatUtcYMD, parseUsd } from '@/shared/format'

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

function summarizePerformanceToDate(args: {
  series: Array<{ t: Date; valueUsd: number }>
  startAt: Date
  endAt: Date
}): BasketPerformanceSummary | null {
  if (args.series.length === 0) return null

  const sorted = args.series
    .slice()
    .sort((a, b) => a.t.getTime() - b.t.getTime())

  const startKey = formatUtcYMD(args.startAt)
  const endKey = formatUtcYMD(args.endAt)

  const endPoint = (() => {
    for (let i = sorted.length - 1; i >= 0; i -= 1) {
      if (formatUtcYMD(sorted[i].t) <= endKey) return sorted[i]
    }
    return null
  })()

  if (!endPoint) return null

  let startIdx = sorted.findIndex((p) => formatUtcYMD(p.t) >= startKey)
  if (startIdx === -1) startIdx = sorted.length - 1

  let startPoint = sorted[startIdx]
  if (startIdx > 0 && formatUtcYMD(startPoint.t) === endKey) {
    startPoint = sorted[startIdx - 1]
  }

  if (startPoint.t.getTime() > endPoint.t.getTime()) return null
  if (!Number.isFinite(startPoint.valueUsd) || startPoint.valueUsd <= 0)
    return null
  if (!Number.isFinite(endPoint.valueUsd)) return null

  return {
    startAt: startPoint.t,
    startValueUsd: startPoint.valueUsd,
    endAt: endPoint.t,
    endValueUsd: endPoint.valueUsd,
    returnPct: (endPoint.valueUsd - startPoint.valueUsd) / startPoint.valueUsd,
  }
}

function groupClosedInvestmentOrders(
  orders: Array<Pick<Order, 'id' | 'createdAt'> & { quote: Order['quote'] }>,
): Map<string, Date> {
  const closedByInvestOrder = new Map<string, Date>()
  for (const order of orders) {
    if (order.quote.kind !== 'EXIT' || !order.quote.exitForOrderId) continue

    const exitForOrderId = order.quote.exitForOrderId
    const existing = closedByInvestOrder.get(exitForOrderId)
    if (!existing || order.createdAt.getTime() > existing.getTime()) {
      closedByInvestOrder.set(exitForOrderId, order.createdAt)
    }
  }
  return closedByInvestOrder
}

function resolveOpenCloseOrderIds(args: {
  order: Order
  successfulOrders: Array<Order>
}): { openOrderId: string; closeOrderId: string | null } {
  const { order, successfulOrders } = args

  if (order.quote.kind === 'EXIT') {
    return {
      openOrderId: order.quote.exitForOrderId ?? order.id,
      closeOrderId: order.id,
    }
  }

  let latestCloseOrderId: string | null = null
  let latestCloseAtMs = -1
  for (const candidate of successfulOrders) {
    if (candidate.quote.kind !== 'EXIT') continue
    if (candidate.quote.exitForOrderId !== order.id) continue
    const closeAtMs = candidate.createdAt.getTime()
    if (closeAtMs > latestCloseAtMs) {
      latestCloseAtMs = closeAtMs
      latestCloseOrderId = candidate.id
    }
  }

  return { openOrderId: order.id, closeOrderId: latestCloseOrderId }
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

      const closedByInvestOrder = groupClosedInvestmentOrders(successOrders)
      const investmentOrders = successOrders
        .filter((o) => o.quote.kind === 'INVEST')
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())

      if (investmentOrders.length === 0) return []

      const limitedInvestmentOrders = investmentOrders.slice(0, input.limit)
      const limitedOrderIds = new Set(
        limitedInvestmentOrders.map((order) => order.id),
      )
      const closedOrdersById = new Map<string, Date>()
      for (const [orderId, closedAt] of closedByInvestOrder.entries()) {
        if (limitedOrderIds.has(orderId)) {
          closedOrdersById.set(orderId, closedAt)
        }
      }

      const investmentOrdersWithStatus = limitedInvestmentOrders.map(
        (order) => {
          const closedAt = closedOrdersById.get(order.id) ?? null
          return {
            order,
            status: closedAt ? 'CLOSED' : 'OPEN',
            closedAt,
          }
        },
      )

      if (investmentOrdersWithStatus.length === 0) return []

      const baskets = await listBaskets()
      const baseBasketById = new Map(baskets.map((b) => [b.id, b] as const))

      const investmentRows = await Promise.all(
        investmentOrdersWithStatus.map(async (investmentOrder) => {
          const order = investmentOrder.order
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

          const closedAt = investmentOrder.closedAt
          const days = daysWindowSince(order.createdAt, closedAt?.getTime())
          let performance = null
          try {
            const series = await getBasketSeries({
              basket: snapshotBasket,
              days,
            })
            performance = summarizePerformanceToDate({
              series,
              startAt: order.createdAt,
              endAt: closedAt ?? new Date(),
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
            status: investmentOrder.status,
            closedAt: investmentOrder.closedAt ?? undefined,
          }
        }),
      )
      return InvestmentRowSchema.array().parse(investmentRows)
    }),
  getInvestmentPerformance: publicProcedure
    .input(z.object({ orderId: z.string().min(1) }))
    .query(async ({ input }) => {
      const order = await getMockOrder(input.orderId)
      if (!order) {
        return null
      }
      const orderWithDisplayMeta = await hydrateOrderDisplayMeta(order)

      const successfulOrders =
        orderWithDisplayMeta.status === 'SUCCESS'
          ? await listMockOrders({
              accountId: orderWithDisplayMeta.intentsAccountId,
              statuses: ['SUCCESS'],
              limit: 2_000,
            })
          : []
      const orderLinks = resolveOpenCloseOrderIds({
        order: orderWithDisplayMeta,
        successfulOrders,
      })

      if (orderWithDisplayMeta.status !== 'SUCCESS') {
        return {
          ...orderLinks,
          order: orderWithDisplayMeta,
          basketName: orderWithDisplayMeta.basketId,
          investedUsd: formatUsd(
            orderWithDisplayMeta.quote.legs.reduce(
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
      const baseBasket = baseBasketById.get(orderWithDisplayMeta.basketId)

      const snapshotBasket = {
        id: orderWithDisplayMeta.basketId,
        name: baseBasket?.name ?? orderWithDisplayMeta.basketId,
        description: baseBasket?.description ?? 'User bucket',
        riskTag: baseBasket?.riskTag ?? 'custom',
        benchmarkIds: baseBasket?.benchmarkIds ?? ['bitcoin', 'sp500', 'gold'],
        components: orderWithDisplayMeta.quote.legs.map((l) => ({
          assetId: l.assetId,
          weightBps: l.weightBps,
        })),
      }

      const investedUsd = orderWithDisplayMeta.quote.legs.reduce(
        (sum, leg) => sum + parseUsd(leg.spendAmountUsd),
        0,
      )

      const days = daysWindowSince(orderWithDisplayMeta.createdAt)
      const comparison = await getBasketComparison({
        basket: snapshotBasket,
        days,
        interval: 'day',
      })

      const performance = summarizePerformanceFromSeries({
        series: comparison.basket,
        startAt: orderWithDisplayMeta.createdAt,
      })

      return {
        ...orderLinks,
        order: orderWithDisplayMeta,
        basketName: snapshotBasket.name,
        investedUsd: formatUsd(investedUsd),
        performance,
        comparison: {
          basketId: orderWithDisplayMeta.basketId,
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
