import { TRPCError } from '@trpc/server'
import { z } from 'zod'

import { publicProcedure } from '../init'

import type { TRPCRouterRecord } from '@trpc/server'
import type { Order, OrderStatus, QuotePreview } from '@/shared/domain/types'

import {
  createMockOrder,
  getMockOrder,
  pollMockOrderStatus,
  submitMockDepositTx,
  upsertMockOrder,
} from '@/server/store/orders'
import {
  oneClickQuote,
  oneClickStatus,
  oneClickSubmitDepositTx,
} from '@/server/integrations/oneclick'
import {
  getOneClickDefaults,
  isOneClickConfigured,
} from '@/server/utils/oneclick'
import {
  aggregateOrderStatus,
  prepareQuoteLegs,
} from '@/server/services/orders'
import { getFundingTokenMeta } from '@/server/services/fundingTokens'
import { getIntentTokenMetadata } from '@/server/services/tokenMetadata'

const AmountSchema = z
  .string()
  .regex(/^\d+(\.\d+)?$/, 'Expected a decimal string')
  .refine((v) => Number(v) > 0, 'Amount must be > 0')

async function withFundingTokenMeta(order: Order): Promise<Order> {
  if (order.quote.fundingToken?.symbol) return order

  const token = await getFundingTokenMeta(order.quote.fundingTokenId)
  if (!token) return order

  return {
    ...order,
    quote: {
      ...order.quote,
      fundingToken: {
        symbol: token.symbol,
        icon: token.icon,
      },
    },
  }
}

async function withQuoteLegTokenMeta(order: Order): Promise<Order> {
  const needsMeta = order.quote.legs.some((leg) => !leg.token?.symbol)
  if (!needsMeta) return order

  const metaById = await getIntentTokenMetadata(
    order.quote.legs.map((leg) => leg.assetId),
  )
  if (metaById.size === 0) return order

  return {
    ...order,
    quote: {
      ...order.quote,
      legs: order.quote.legs.map((leg) => {
        if (leg.token?.symbol) return leg
        const meta = metaById.get(leg.assetId)
        if (!meta) return leg
        return {
          ...leg,
          token: {
            symbol: meta.symbol ?? leg.assetId,
            icon: meta.icon,
          },
        }
      }),
    },
  }
}

async function hydrateOrderDisplayMeta(order: Order): Promise<Order> {
  const withFunding = await withFundingTokenMeta(order)
  return await withQuoteLegTokenMeta(withFunding)
}

export const ordersRouter = {
  preview: publicProcedure
    .input(
      z.object({
        basketId: z.string().min(1),
        fundingTokenId: z.string().min(1),
        spendAmount: AmountSchema,
        slippageBps: z.number().int().min(0).max(2_000).default(50),
      }),
    )
    .mutation(async ({ input }) => {
      const { basket, fundingToken, legs, allocationsBase } =
        await prepareQuoteLegs(input, getFundingTokenMeta)

      if (isOneClickConfigured()) {
        const { intentsAccount, referral, deadlineMs } = getOneClickDefaults()
        const deadline = new Date(Date.now() + deadlineMs).toISOString()

        const quotes = await Promise.all(
          basket.components.map((component, idx) =>
            oneClickQuote({
              dry: true,
              depositMode: 'SIMPLE',
              swapType: 'EXACT_INPUT',
              slippageTolerance: input.slippageBps,
              originAsset: input.fundingTokenId,
              depositType: 'INTENTS',
              destinationAsset: component.assetId,
              amount: (allocationsBase[idx] ?? 0n).toString(),
              refundTo: intentsAccount,
              refundType: 'INTENTS',
              recipient: intentsAccount,
              recipientType: 'INTENTS',
              deadline,
              referral,
              quoteWaitingTimeMs: 0,
            }),
          ),
        )

        for (const [idx, q] of quotes.entries()) {
          const leg = legs[idx]
          leg.estimatedOutAmount = q.quote.amountOut
          leg.estimatedOutAmountFormatted = q.quote.amountOutFormatted
          leg.minOutAmount = q.quote.minAmountOut
        }
      }

      const preview: QuotePreview = {
        basketId: basket.id,
        fundingTokenId: fundingToken.id,
        fundingToken: {
          symbol: fundingToken.symbol,
          icon: fundingToken.icon,
        },
        spendAmount: input.spendAmount,
        slippageBps: input.slippageBps,
        legs,
        disclaimer: isOneClickConfigured()
          ? 'Live quote preview via 1Click (dry run). USD values are display-only; do not use for business logic.'
          : 'USD values are display-only; do not use for business logic.',
      }

      return preview
    }),

  confirm: publicProcedure
    .input(
      z.object({
        basketId: z.string().min(1),
        fundingTokenId: z.string().min(1),
        spendAmount: AmountSchema,
        slippageBps: z.number().int().min(0).max(2_000).default(50),
        intentsAccountId: z.string().min(1).optional(),
        depositType: z.enum(['INTENTS', 'ORIGIN_CHAIN']).default('INTENTS'),
        fundingWalletAddress: z.string().min(1).optional(),
      }),
    )
    .mutation(async ({ input }) => {
      const { basket, fundingToken, legs, allocationsBase } =
        await prepareQuoteLegs(input, getFundingTokenMeta)

      const quote: QuotePreview = {
        basketId: basket.id,
        fundingTokenId: fundingToken.id,
        fundingToken: {
          symbol: fundingToken.symbol,
          icon: fundingToken.icon,
        },
        spendAmount: input.spendAmount,
        slippageBps: input.slippageBps,
        legs,
        disclaimer: isOneClickConfigured()
          ? 'Execution via 1Click. USD values are display-only; do not use for business logic.'
          : 'USD values are display-only; do not use for business logic.',
      }

      if (!isOneClickConfigured()) {
        return await createMockOrder({
          basketId: basket.id,
          quote,
          intentsAccountId: input.intentsAccountId,
        })
      }

      if (!input.intentsAccountId) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Connect your wallet to execute via Intents.',
        })
      }

      if (input.depositType === 'ORIGIN_CHAIN' && !input.fundingWalletAddress) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Connect your funding wallet to execute this deposit.',
        })
      }

      const { referral, deadlineMs } = getOneClickDefaults()
      const deadline = new Date(Date.now() + deadlineMs).toISOString()
      const refundType =
        input.depositType === 'INTENTS' ? 'INTENTS' : 'ORIGIN_CHAIN'
      const refundTo =
        input.depositType === 'INTENTS'
          ? input.intentsAccountId
          : input.fundingWalletAddress!

      const quoteResponses = await Promise.all(
        basket.components.map((component, idx) =>
          oneClickQuote({
            dry: false,
            depositMode: 'SIMPLE',
            swapType: 'EXACT_INPUT',
            slippageTolerance: input.slippageBps,
            originAsset: input.fundingTokenId,
            depositType: input.depositType,
            destinationAsset: component.assetId,
            amount: (allocationsBase[idx] ?? 0n).toString(),
            refundTo,
            refundType,
            recipient: input.intentsAccountId,
            recipientType: 'INTENTS',
            deadline,
            referral,
            quoteWaitingTimeMs: 0,
          }),
        ),
      )

      for (const [idx, res] of quoteResponses.entries()) {
        const leg = quote.legs[idx]
        leg.estimatedOutAmount = res.quote.amountOut
        leg.estimatedOutAmountFormatted = res.quote.amountOutFormatted
        leg.minOutAmount = res.quote.minAmountOut
      }

      const now = new Date()
      const order: Order = {
        id: crypto.randomUUID(),
        basketId: basket.id,
        createdAt: now,
        updatedAt: now,
        status: 'PENDING_DEPOSIT',
        quote,
        intentsAccountId: input.intentsAccountId,
        swapLegs: quoteResponses.map((res, idx) => {
          const destinationAssetId = basket.components[idx]?.assetId
          if (!destinationAssetId) {
            throw new TRPCError({
              code: 'INTERNAL_SERVER_ERROR',
              message: 'Invalid basket leg mapping',
            })
          }

          const depositAddress = res.quote.depositAddress
          if (!depositAddress) {
            throw new TRPCError({
              code: 'INTERNAL_SERVER_ERROR',
              message:
                '1Click quote missing depositAddress (did you set dry=false?)',
            })
          }

          return {
            destinationAssetId,
            depositAddress,
            depositMemo: res.quote.depositMemo,
            depositType: input.depositType,
            amountIn: res.quote.amountIn,
            amountInFormatted: res.quote.amountInFormatted,
            minAmountOut: res.quote.minAmountOut,
            amountOutFormatted: res.quote.amountOutFormatted,
            status: 'PENDING_DEPOSIT' as const,
            correlationId: res.correlationId,
            signature: res.signature,
          }
        }),
      }

      return await upsertMockOrder(order)
    }),

  submitDepositTx: publicProcedure
    .input(
      z.object({
        orderId: z.string().min(1),
        txHash: z.string().min(1),
      }),
    )
    .mutation(async ({ input }) => {
      const existing = await getMockOrder(input.orderId)
      if (!existing) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Order not found' })
      }

      const isOneClickOrder = existing.swapLegs.some((l) => l.correlationId)
      const depositType = existing.swapLegs[0]?.depositType ?? 'INTENTS'

      if (!isOneClickConfigured() || !isOneClickOrder) {
        const next = await submitMockDepositTx({
          orderId: input.orderId,
          txHash: input.txHash,
        })
        if (!next) {
          throw new TRPCError({ code: 'NOT_FOUND', message: 'Order not found' })
        }
        return await hydrateOrderDisplayMeta(next)
      }

      if (depositType === 'ORIGIN_CHAIN') {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message:
            'Manual deposit submission is not supported for origin-chain deposits. Use status polling instead.',
        })
      }

      await Promise.all(
        existing.swapLegs.map((leg) =>
          oneClickSubmitDepositTx({
            txHash: input.txHash,
            depositAddress: leg.depositAddress,
            nearSenderAccount: existing.intentsAccountId,
            memo: leg.depositMemo,
          }),
        ),
      )

      const now = new Date()
      const next: Order = {
        ...existing,
        depositTxHash: input.txHash,
        depositSubmittedAt: now,
        status: 'KNOWN_DEPOSIT_TX',
        swapLegs: existing.swapLegs.map((leg) => ({
          ...leg,
          status:
            leg.status === 'PENDING_DEPOSIT' ? 'KNOWN_DEPOSIT_TX' : leg.status,
        })),
        updatedAt: now,
      }

      const saved = await upsertMockOrder(next)
      return await hydrateOrderDisplayMeta(saved)
    }),

  pollStatus: publicProcedure
    .input(z.object({ orderId: z.string().min(1) }))
    .query(async ({ input }) => {
      const existing = await getMockOrder(input.orderId)
      if (!existing) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Order not found' })
      }

      const isOneClickOrder = existing.swapLegs.some((l) => l.correlationId)
      if (!isOneClickConfigured() || !isOneClickOrder) {
        const next = await pollMockOrderStatus(input.orderId)
        if (!next) {
          throw new TRPCError({ code: 'NOT_FOUND', message: 'Order not found' })
        }
        return await hydrateOrderDisplayMeta(next)
      }

      const statuses = await Promise.all(
        existing.swapLegs.map(async (leg) => {
          const params: Record<string, string> = {
            depositAddress: leg.depositAddress,
          }
          if (leg.depositMemo) {
            params.depositMemo = leg.depositMemo
          }

          const res = await oneClickStatus(params)
          return {
            status: res.status as OrderStatus,
            updatedAt: new Date(res.updatedAt),
          }
        }),
      )

      const swapLegs = existing.swapLegs.map((leg, idx) => ({
        ...leg,
        status: statuses[idx]?.status ?? leg.status,
        updatedAt: statuses[idx]?.updatedAt ?? leg.updatedAt,
      }))

      const now = new Date()
      const next: Order = {
        ...existing,
        status: aggregateOrderStatus(swapLegs.map((l) => l.status)),
        swapLegs,
        updatedAt: now,
      }

      const saved = await upsertMockOrder(next)
      return await hydrateOrderDisplayMeta(saved)
    }),
} satisfies TRPCRouterRecord
