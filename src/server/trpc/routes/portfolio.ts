import { z } from 'zod'

import { publicProcedure } from '../init'

import type { TRPCRouterRecord } from '@trpc/server'

import type { BasketPerformanceSummary, Order } from '@/shared/domain/types'
import type { InvestmentViewTable } from '@/server/db/appDb'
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
import { DAY_MS } from '@/shared/time'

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

type InvestmentLifecycleLegDetails = {
  legIndex: number
  status: Order['swapLegs'][number]['status']
  intentHashes: Array<string>
  nearTxHashes: Array<string>
  originTxHashes: Array<string>
  destinationTxHashes: Array<string>
}

type InvestmentLifecyclePoint = {
  intentHash: string | null
  txHash: string | null
  blockHeight: number | null
  blockTimestamp: Date | null
}

type InvestmentLifecycleDetails = {
  openAt: Date | null
  closeAt: Date | null
  open: InvestmentLifecyclePoint
  close: InvestmentLifecyclePoint
  legs: Array<InvestmentLifecycleLegDetails>
}

function parseDateOrNull(value: string | null | undefined): Date | null {
  if (!value) return null
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function normalizeHashList(value: Array<string> | undefined): Array<string> {
  if (!value?.length) return []
  return value.map((v) => v.trim()).filter(Boolean)
}

function buildLifecycleLegDetails(
  order: Order,
): Array<InvestmentLifecycleLegDetails> {
  return order.swapLegs.map((leg, legIndex) => ({
    legIndex,
    status: leg.status,
    intentHashes: normalizeHashList(leg.swapDetails?.intentHashes),
    nearTxHashes: normalizeHashList(leg.swapDetails?.nearTxHashes),
    originTxHashes: normalizeHashList(
      leg.swapDetails?.originChainTxHashes?.map((tx) => tx.hash),
    ),
    destinationTxHashes: normalizeHashList(
      leg.swapDetails?.destinationChainTxHashes?.map((tx) => tx.hash),
    ),
  }))
}

function firstHashFromDetails(order: Order): {
  intentHash: string | null
  txHash: string | null
} {
  let intentHash: string | null = null
  let txHash: string | null = null

  for (const leg of order.swapLegs) {
    if (!intentHash) {
      intentHash =
        leg.swapDetails?.intentHashes
          ?.map((value) => value.trim())
          .find(Boolean) ?? null
    }

    if (!txHash) {
      txHash =
        leg.swapDetails?.nearTxHashes
          ?.map((value) => value.trim())
          .find(Boolean) ??
        leg.swapDetails?.originChainTxHashes
          ?.map((tx) => tx.hash.trim())
          .find(Boolean) ??
        leg.swapDetails?.destinationChainTxHashes
          ?.map((tx) => tx.hash.trim())
          .find(Boolean) ??
        null
    }
  }

  txHash = txHash ?? order.depositTxHash ?? null

  return { intentHash, txHash }
}

async function findInvestmentViewRow(
  investmentOrderId: string,
): Promise<InvestmentViewTable | null> {
  const db = getAppDb()
  try {
    const row = await db
      .selectFrom('investment_view')
      .selectAll()
      .where('investment_order_id', '=', investmentOrderId)
      .executeTakeFirst()
    return row ?? null
  } catch (err) {
    const maybePg = err as { code?: string; message?: string } | null
    const msg = maybePg?.message ?? ''
    if (
      maybePg?.code === '42P01' ||
      /relation\s+"?investment_view"?\s+does not exist/i.test(msg)
    ) {
      return null
    }
    throw err
  }
}

function buildLifecycle(args: {
  order: Order
  view: InvestmentViewTable | null
}): InvestmentLifecycleDetails {
  const fallbackHashes = firstHashFromDetails(args.order)
  const view = args.view
  const openAt =
    parseDateOrNull(view?.open_at) ??
    args.order.openSettledAt ??
    args.order.createdAt

  const closeAt =
    parseDateOrNull(view?.close_at) ?? args.order.closeSettledAt ?? null

  return {
    openAt,
    closeAt,
    open: {
      intentHash:
        view?.open_intent_hash ??
        args.order.openIntentHash ??
        fallbackHashes.intentHash,
      txHash:
        view?.open_tx_hash ?? args.order.openTxHash ?? fallbackHashes.txHash,
      blockHeight:
        view?.open_block_height ?? args.order.openBlockHeight ?? null,
      blockTimestamp:
        parseDateOrNull(view?.open_block_timestamp) ??
        args.order.openBlockTimestamp ??
        null,
    },
    close: {
      intentHash: view?.close_intent_hash ?? args.order.closeIntentHash ?? null,
      txHash: view?.close_tx_hash ?? args.order.closeTxHash ?? null,
      blockHeight:
        view?.close_block_height ?? args.order.closeBlockHeight ?? null,
      blockTimestamp:
        parseDateOrNull(view?.close_block_timestamp) ??
        args.order.closeBlockTimestamp ??
        null,
    },
    legs: buildLifecycleLegDetails(args.order),
  }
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
        .selectFrom('v2_ledger_transactions as tx')
        .innerJoin('v2_ledger_entries as e', 'e.ledger_transaction_id', 'tx.id')
        .select([
          'tx.occurred_at',
          'tx.source',
          'tx.source_ref',
          'tx.order_id',
          'tx.intent_hash',
          'tx.tx_hash',
          'tx.block_height',
          'tx.block_timestamp',
          'tx.is_provisional',
          'tx.created_at as transaction_created_at',
          'e.ledger_transaction_id',
          'e.token_id',
          'e.delta_base',
          'e.delta_usd',
          'e.created_at as entry_created_at',
        ])
        .where('tx.user_id', '=', input.intentsAccountId)
        .orderBy('tx.occurred_at', 'desc')
        .orderBy('e.ledger_transaction_id', 'desc')
        .orderBy('e.token_id', 'asc')
        .limit(input.limit)
        .execute()

      const header = [
        'occurred_at',
        'source',
        'source_ref',
        'transaction_id',
        'order_id',
        'intent_hash',
        'tx_hash',
        'block_height',
        'block_timestamp',
        'is_provisional',
        'token_id',
        'delta_base',
        'delta_usd',
        'transaction_created_at',
        'entry_created_at',
      ]

      const lines = [header.join(',')]

      for (const row of rows) {
        const fields = [
          csvCell(toIsoOrEmpty(row.occurred_at)),
          csvCell(toIsoOrEmpty(row.source)),
          csvCell(toIsoOrEmpty(row.source_ref)),
          csvCell(toIsoOrEmpty(row.ledger_transaction_id)),
          csvCell(toIsoOrEmpty(row.order_id)),
          csvCell(toIsoOrEmpty(row.intent_hash)),
          csvCell(toIsoOrEmpty(row.tx_hash)),
          csvCell(toIsoOrEmpty(row.block_height)),
          csvCell(toIsoOrEmpty(row.block_timestamp)),
          csvCell(toIsoOrEmpty(row.is_provisional)),
          csvCell(toIsoOrEmpty(row.token_id)),
          csvCell(toIsoOrEmpty(row.delta_base)),
          csvCell(toIsoOrEmpty(row.delta_usd)),
          csvCell(toIsoOrEmpty(row.transaction_created_at)),
          csvCell(toIsoOrEmpty(row.entry_created_at)),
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
      const investmentOrderId =
        orderWithDisplayMeta.quote.kind === 'EXIT'
          ? (orderWithDisplayMeta.quote.exitForOrderId ??
            orderWithDisplayMeta.id)
          : orderWithDisplayMeta.id
      const investmentView = await findInvestmentViewRow(investmentOrderId)

      const successfulOrders =
        orderWithDisplayMeta.status === 'SUCCESS'
          ? await listMockOrders({
              accountId: orderWithDisplayMeta.intentsAccountId,
              statuses: ['SUCCESS'],
              limit: 2_000,
            })
          : []
      const fallbackOrderLinks = resolveOpenCloseOrderIds({
        order: orderWithDisplayMeta,
        successfulOrders,
      })
      const orderLinks = {
        openOrderId:
          investmentView?.open_order_id ?? fallbackOrderLinks.openOrderId,
        closeOrderId:
          investmentView?.close_order_id ?? fallbackOrderLinks.closeOrderId,
      }
      const lifecycle = buildLifecycle({
        order: orderWithDisplayMeta,
        view: investmentView,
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
          lifecycle,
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

      const openAt = lifecycle.openAt ?? orderWithDisplayMeta.createdAt
      const closeAt = lifecycle.closeAt
      const days = daysWindowSince(openAt)
      const comparisonInterval =
        (closeAt ?? new Date()).getTime() - openAt.getTime() < DAY_MS
          ? 'hour'
          : 'day'
      const comparison = await getBasketComparison({
        basket: snapshotBasket,
        days,
        interval: comparisonInterval,
      })

      const performance =
        summarizePerformanceToDate({
          series: comparison.basket,
          startAt: openAt,
          endAt: closeAt ?? new Date(),
        }) ??
        summarizePerformanceFromSeries({
          series: comparison.basket,
          startAt: openAt,
        })

      return {
        ...orderLinks,
        order: orderWithDisplayMeta,
        basketName: snapshotBasket.name,
        investedUsd: formatUsd(investedUsd),
        lifecycle,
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
