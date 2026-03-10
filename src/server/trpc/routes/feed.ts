import { z } from 'zod'

import { publicProcedure } from '../init'

import type { TRPCRouterRecord } from '@trpc/server'
import type { FeedItem } from '@/shared/domain/types'

import { listBuckets } from '@/server/store/buckets'
import { listInvestmentsByIds } from '@/server/store/investments'
import { listOrdersWithActorIdentity } from '@/server/store/orders'
import { computeInvestmentAccounting } from '@/server/services/investmentAccounting'
import { getTokenDisplayByAssetIds } from '@/server/services/tokenDisplay'

function parseDecimal(raw: string): { whole: string; frac: string } | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null

  const [whole, frac = ''] = trimmed.split('.')
  return { whole, frac }
}

function sumDecimalStrings(values: Array<string>): string | null {
  if (values.length === 0) return null

  const parsed = values
    .map((raw) => parseDecimal(raw))
    .filter((value): value is { whole: string; frac: string } => value !== null)
  if (!parsed.length || parsed.length !== values.length) return null

  const maxFracDigits = parsed.reduce(
    (max, value) => Math.max(max, value.frac.length),
    0,
  )
  const scale = 10n ** BigInt(maxFracDigits)
  let sum = 0n

  for (const value of parsed) {
    const baseDigits = `${value.whole}${value.frac.padEnd(maxFracDigits, '0')}`
    sum += BigInt(baseDigits)
  }

  const whole = (sum / scale).toString()
  if (maxFracDigits === 0) return whole

  const frac = (sum % scale).toString().padStart(maxFracDigits, '0')
  const trimmedFrac = frac.replace(/0+$/, '')
  if (!trimmedFrac.length) return whole
  return `${whole}.${trimmedFrac}`
}

export const feedRouter = {
  list: publicProcedure
    .input(
      z.object({
        accountId: z.string().min(1).optional(),
        limit: z.number().int().min(1).max(50).default(25),
      }),
    )
    .query(async ({ input }) => {
      const ordersWithIdentity = await listOrdersWithActorIdentity({
        accountId: input.accountId,
        limit: input.limit,
      })
      const orders = ordersWithIdentity.map((entry) => entry.order)

      const [buckets, investments] = await Promise.all([
        listBuckets(),
        listInvestmentsByIds({
          investmentIds: Array.from(
            new Set(orders.map((order) => order.investmentId)),
          ),
        }),
      ])
      const baseBucketById = new Map(buckets.map((b) => [b.id, b] as const))
      const investmentById = new Map(
        investments.map((investment) => [investment.id, investment]),
      )
      const accountingSnapshot = await computeInvestmentAccounting({
        investments,
      })
      const tokenIds = Array.from(
        new Set(
          orders.flatMap((order) => [
            order.quote.fundingTokenId,
            ...order.quote.legs.map((leg) => leg.assetId),
            ...order.quote.legs.map(
              (leg, idx) =>
                leg.originAssetId ??
                order.swapLegs[idx]?.fundingTokenId ??
                order.quote.fundingTokenId,
            ),
          ]),
        ),
      )
      const tokenById = await getTokenDisplayByAssetIds(tokenIds)

      const items = ordersWithIdentity.map((entry) => {
        const order = entry.order
        const baseBucket = baseBucketById.get(order.bucketId)
        const investment = investmentById.get(order.investmentId)
        const accounting = accountingSnapshot.byInvestmentId.get(
          order.investmentId,
        )
        const investedUsd = accounting?.investedUsd ?? 0
        const currentValueUsd = accounting?.currentValueUsd ?? 0
        const performance: FeedItem['performance'] =
          investedUsd > 0
            ? {
                startAt: investment?.openAt ?? order.createdAt,
                startValueUsd: investedUsd,
                endAt: investment?.closeAt ?? accountingSnapshot.asOf,
                endValueUsd: currentValueUsd,
                returnPct: (accounting?.pnlPct ?? 0) / 100,
              }
            : null

        const bucketCompositionLegs = order.quote.legs
          .map((leg) => {
            const rawAmount =
              leg.estimatedOutAmountFormatted ?? leg.estimatedOutAmount
            const amount = rawAmount?.trim()
            if (!amount) return null

            const icon =
              tokenById.get(leg.assetId)?.icon?.trim() ??
              leg.token?.icon?.trim()
            const rawSymbol =
              tokenById.get(leg.assetId)?.symbol ??
              leg.token?.symbol ??
              leg.assetId
            const symbol = rawSymbol.trim()
            if (!symbol) return null

            return {
              assetId: leg.assetId,
              symbol,
              ...(icon ? { icon } : {}),
              amount,
            }
          })
          .filter(
            (
              leg,
            ): leg is {
              assetId: string
              symbol: string
              icon?: string
              amount: string
            } => leg !== null,
          )

        const orderSoldLegs = order.quote.legs
          .map((leg) => {
            const amountIn = leg.spendAmount.trim()
            if (!amountIn) return null

            const icon =
              tokenById.get(leg.assetId)?.icon?.trim() ??
              leg.token?.icon?.trim()
            const rawSymbol =
              tokenById.get(leg.assetId)?.symbol ??
              leg.token?.symbol ??
              leg.assetId
            const symbol = rawSymbol.trim()
            if (!symbol) return null

            return {
              assetId: leg.assetId,
              symbol,
              ...(icon ? { icon } : {}),
              amountIn,
            }
          })
          .filter(
            (
              leg,
            ): leg is {
              assetId: string
              symbol: string
              icon?: string
              amountIn: string
            } => leg !== null,
          )

        const stableAmountInputs =
          order.quote.kind === 'EXIT'
            ? order.quote.legs
                .map(
                  (leg) =>
                    leg.estimatedOutAmountFormatted ?? leg.estimatedOutAmount,
                )
                .filter((value): value is string => Boolean(value))
            : [order.quote.spendAmount]
        const stableAmount =
          sumDecimalStrings(stableAmountInputs) ?? order.quote.spendAmount
        const isRebalanceOrder = order.quote.kind === 'REBALANCE'

        return {
          id: order.id,
          type: 'BUCKET_ORDER',
          createdAt: order.createdAt,
          actorAccountId: order.intentsAccountId,
          actorChainType: entry.actorChainType,
          actorAddress: entry.actorAddress,
          bucketId: order.bucketId,
          bucketName: baseBucket?.name ?? order.bucketId,
          bucketCompositionLegs,
          orderSoldLegs: isRebalanceOrder
            ? order.quote.legs
                .map((leg, idx) => {
                  const originAssetId =
                    leg.originAssetId ??
                    order.swapLegs[idx]?.fundingTokenId ??
                    order.quote.fundingTokenId
                  const amountIn = leg.spendAmount.trim()
                  if (!originAssetId || !amountIn) return null

                  const icon =
                    leg.originToken?.icon?.trim() ??
                    tokenById.get(originAssetId)?.icon?.trim()
                  const rawSymbol =
                    leg.originToken?.symbol ??
                    tokenById.get(originAssetId)?.symbol ??
                    originAssetId
                  const symbol = rawSymbol.trim()
                  if (!symbol) return null

                  return {
                    assetId: originAssetId,
                    symbol,
                    ...(icon ? { icon } : {}),
                    amountIn,
                  }
                })
                .filter(
                  (
                    leg,
                  ): leg is {
                    assetId: string
                    symbol: string
                    icon?: string
                    amountIn: string
                  } => leg !== null,
                )
            : orderSoldLegs,
          investmentId: order.investmentId,
          orderId: order.id,
          orderKind: order.quote.kind,
          orderSpendAmount: stableAmount,
          orderFundingTokenId: order.quote.fundingTokenId,
          orderFundingTokenSymbol:
            tokenById.get(order.quote.fundingTokenId)?.symbol ??
            order.quote.fundingTokenId,
          orderFundingTokenIcon:
            tokenById.get(order.quote.fundingTokenId)?.icon?.trim() ||
            undefined,
          orderStatus: order.status,
          performance,
        } satisfies FeedItem
      })

      return items
    }),
} satisfies TRPCRouterRecord
