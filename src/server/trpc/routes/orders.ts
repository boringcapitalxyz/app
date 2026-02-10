import { authIdentity, messageFactory } from '@defuse-protocol/internal-utils'
import { TRPCError } from '@trpc/server'
import { z } from 'zod'

import { publicProcedure } from '../init'

import type { TRPCRouterRecord } from '@trpc/server'
import type { Order, OrderStatus, QuotePreview } from '@/shared/domain/types'

import { getMockOrder, upsertMockOrder } from '@/server/store/orders'
import {
  oneClickQuote,
  oneClickStatus,
  oneClickSubmitDepositTx,
} from '@/server/integrations/oneclick'
import {
  getOneClickAppFees,
  getOneClickDefaults,
  isOneClickConfigured,
} from '@/server/utils/oneclick'
import {
  aggregateOrderStatus,
  prepareMultiSwapLegs,
  prepareQuoteLegs,
} from '@/server/services/orders'
import { getFundingTokenMeta } from '@/server/services/fundingTokens'
import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import { getIntentTokenMetadata } from '@/server/services/tokenMetadata'
import { HTTPError } from '@/server/lib/http'

const AmountSchema = z
  .string()
  .regex(/^\d+(\.\d+)?$/, 'Expected a decimal string')
  .refine((v) => Number(v) > 0, 'Amount must be > 0')

const BaseUnitAmountSchema = z
  .string()
  .regex(/^\d+$/, 'Expected an integer string')
  .refine((v) => BigInt(v) > 0n, 'Amount must be > 0')

const FundingAllocationSchema = z.object({
  fundingTokenId: z.string().min(1),
  amountBase: BaseUnitAmountSchema,
})

const FundingSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('SINGLE'),
    fundingTokenId: z.string().min(1),
  }),
  z.object({
    mode: z.literal('MULTI'),
    allocations: z.array(FundingAllocationSchema).min(1).max(12),
  }),
])

function normalizeOneClickChainSlug(raw: string): string {
  const value = raw.trim().toLowerCase()
  const normalized: Record<string, string> = {
    ethereum: 'eth',
    eth: 'eth',
    solana: 'sol',
    sol: 'sol',
    near: 'near',
    arbitrum: 'arb',
    arb: 'arb',
    optimism: 'op',
    op: 'op',
    polygon: 'pol',
    pol: 'pol',
    avalanche: 'avax',
    avax: 'avax',
    'binance-smart-chain': 'bsc',
    binance: 'bsc',
    bsc: 'bsc',
  }

  return normalized[value] ?? value
}

function dummyRefundToForChain(
  chain: string,
  nearFallbackAccount: string,
): string {
  if (chain === 'near') return nearFallbackAccount
  if (chain === 'sol') return '11111111111111111111111111111111'
  return '0x0000000000000000000000000000000000000000'
}

function sanitizeHttpErrorMessage(message: string): string {
  const m = message.match(/^HTTP \d+ [^:]+ for [^:]+: (.*)$/)
  const details = (m?.[1] ?? message).trim()
  return details.replace(/\s*correlationId=[0-9a-f-]+\b/gi, '').trim()
}

function isOneClickBridgeAmountTooLowError(err: unknown): err is HTTPError {
  if (!(err instanceof HTTPError)) return false
  if (err.status !== 400) return false
  return /amount is too low for bridge/i.test(err.message)
}

function parseOneClickBridgeMinAmount(errorMessage: string): string | null {
  const m = errorMessage.match(/amount is too low for bridge.*?at least (\d+)/i)
  return m?.[1] ?? null
}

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
        funding: FundingSchema,
        spendAmount: AmountSchema,
        slippageBps: z.number().int().min(0).max(2_000).default(50),
        intentsAccountId: z.string().min(1),
        depositType: z.enum(['INTENTS', 'ORIGIN_CHAIN']).default('INTENTS'),
      }),
    )
    .mutation(async ({ input }) => {
      if (!isOneClickConfigured()) {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message:
            '1Click is not configured (missing ONECLICK_BASE_URL). Set it in app/.env.',
        })
      }

      type SingleQuotePlan = Awaited<ReturnType<typeof prepareQuoteLegs>>
      type MultiQuotePlan = Awaited<ReturnType<typeof prepareMultiSwapLegs>>

      const quotePlan =
        input.funding.mode === 'SINGLE'
          ? await prepareQuoteLegs(
              {
                basketId: input.basketId,
                fundingTokenId: input.funding.fundingTokenId,
                spendAmount: input.spendAmount,
                slippageBps: input.slippageBps,
              },
              getFundingTokenMeta,
            )
          : await prepareMultiSwapLegs(
              {
                basketId: input.basketId,
                fundingAllocations: input.funding.allocations.map((a) => ({
                  fundingTokenId: a.fundingTokenId,
                  amountBase: BigInt(a.amountBase),
                })),
              },
              getFundingTokenMeta,
            )

      let basket: SingleQuotePlan['basket']
      let fundingToken: SingleQuotePlan['fundingToken']
      let legs: SingleQuotePlan['legs']
      let swapLegs: Array<{
        fundingTokenId: string
        destinationAssetId: string
        amountBase: bigint
      }>

      if (input.funding.mode === 'SINGLE') {
        const plan = quotePlan as SingleQuotePlan
        const fundingTokenId = input.funding.fundingTokenId
        basket = plan.basket
        fundingToken = plan.fundingToken
        legs = plan.legs
        swapLegs = basket.components.map((component, idx) => ({
          fundingTokenId,
          destinationAssetId: component.assetId,
          amountBase: plan.allocationsBase[idx] ?? 0n,
        }))
      } else {
        const plan = quotePlan as MultiQuotePlan
        basket = plan.basket
        fundingToken = plan.fundingToken
        legs = plan.legs
        swapLegs = plan.swapLegs.map((l) => ({
          fundingTokenId: l.fundingTokenId,
          destinationAssetId: l.destinationAssetId,
          amountBase: l.amountBase,
        }))
      }

      const { referral, deadlineMs } = getOneClickDefaults()
      const deadline = new Date(Date.now() + deadlineMs).toISOString()
      const appFees = getOneClickAppFees()

      const oneClickTokens = await getOneClickTokenList()
      const tokenInfo = oneClickTokens.find(
        (t) => t.assetId === fundingToken.id,
      )
      const chain = normalizeOneClickChainSlug(tokenInfo?.blockchain ?? 'near')
      const refundType =
        input.depositType === 'INTENTS' ? 'INTENTS' : 'ORIGIN_CHAIN'
      const refundTo =
        input.depositType === 'INTENTS'
          ? input.intentsAccountId
          : dummyRefundToForChain(chain, input.intentsAccountId)
      const fundingTokenTransferAssetId =
        tokenInfo && tokenInfo.assetId.startsWith('1cs_v1:')
          ? tokenInfo.assetId
          : undefined

      const quotes = await Promise.all(
        swapLegs.map((swapLeg) =>
          oneClickQuote({
            dry: true,
            depositMode: 'SIMPLE',
            swapType: 'EXACT_INPUT',
            slippageTolerance: input.slippageBps,
            originAsset: swapLeg.fundingTokenId,
            depositType: input.depositType,
            destinationAsset: swapLeg.destinationAssetId,
            amount: swapLeg.amountBase.toString(),
            refundTo,
            refundType,
            recipient: input.intentsAccountId,
            recipientType: 'INTENTS',
            deadline,
            referral,
            ...(appFees ? { appFees } : {}),
            quoteWaitingTimeMs: 0,
          }),
        ),
      )

      for (const [idx, q] of quotes.entries()) {
        const leg = legs[idx]
        leg.spendAmountUsd = q.quote.amountInUsd
        leg.estimatedOutAmount = q.quote.amountOut
        leg.estimatedOutAmountFormatted = q.quote.amountOutFormatted
        leg.estimatedOutAmountUsd = q.quote.amountOutUsd
        leg.minOutAmount = q.quote.minAmountOut
      }

      const preview: QuotePreview = {
        basketId: basket.id,
        fundingTokenId: fundingToken.id,
        fundingTokenTransferAssetId,
        fundingToken: {
          symbol: fundingToken.symbol,
          icon: fundingToken.icon,
        },
        kind: 'INVEST',
        spendAmount: input.spendAmount,
        slippageBps: input.slippageBps,
        legs,
        disclaimer:
          input.funding.mode === 'MULTI'
            ? 'Live quote preview via 1Click (dry run). Multi-chain funding enabled. USD values are display-only; do not use for business logic.'
            : 'Live quote preview via 1Click (dry run). USD values are display-only; do not use for business logic.',
      }

      return preview
    }),

  confirm: publicProcedure
    .input(
      z.object({
        basketId: z.string().min(1),
        funding: FundingSchema,
        spendAmount: AmountSchema,
        slippageBps: z.number().int().min(0).max(2_000).default(50),
        userAddress: z.string().min(1),
        userChainType: z.enum(['evm', 'solana', 'near', 'webauthn']),
      }),
    )
    .mutation(async ({ input }) => {
      if (!isOneClickConfigured()) {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message:
            '1Click is not configured (missing ONECLICK_BASE_URL). Set it in app/.env.',
        })
      }

      type SingleQuotePlan = Awaited<ReturnType<typeof prepareQuoteLegs>>
      type MultiQuotePlan = Awaited<ReturnType<typeof prepareMultiSwapLegs>>

      const quotePlan =
        input.funding.mode === 'SINGLE'
          ? await prepareQuoteLegs(
              {
                basketId: input.basketId,
                fundingTokenId: input.funding.fundingTokenId,
                spendAmount: input.spendAmount,
                slippageBps: input.slippageBps,
              },
              getFundingTokenMeta,
            )
          : await prepareMultiSwapLegs(
              {
                basketId: input.basketId,
                fundingAllocations: input.funding.allocations.map((a) => ({
                  fundingTokenId: a.fundingTokenId,
                  amountBase: BigInt(a.amountBase),
                })),
              },
              getFundingTokenMeta,
            )

      let basket: SingleQuotePlan['basket']
      let fundingToken: SingleQuotePlan['fundingToken']
      let legs: SingleQuotePlan['legs']
      let swapPlan: Array<{
        fundingTokenId: string
        destinationAssetId: string
        amountBase: bigint
      }>

      if (input.funding.mode === 'SINGLE') {
        const plan = quotePlan as SingleQuotePlan
        const fundingTokenId = input.funding.fundingTokenId
        basket = plan.basket
        fundingToken = plan.fundingToken
        legs = plan.legs
        swapPlan = basket.components.map((component, idx) => ({
          fundingTokenId,
          destinationAssetId: component.assetId,
          amountBase: plan.allocationsBase[idx] ?? 0n,
        }))
      } else {
        const plan = quotePlan as MultiQuotePlan
        basket = plan.basket
        fundingToken = plan.fundingToken
        legs = plan.legs
        swapPlan = plan.swapLegs.map((l) => ({
          fundingTokenId: l.fundingTokenId,
          destinationAssetId: l.destinationAssetId,
          amountBase: l.amountBase,
        }))
      }

      const quote: QuotePreview = {
        basketId: basket.id,
        fundingTokenId: fundingToken.id,
        fundingTokenTransferAssetId: undefined,
        fundingToken: {
          symbol: fundingToken.symbol,
          icon: fundingToken.icon,
        },
        kind: 'INVEST',
        spendAmount: input.spendAmount,
        slippageBps: input.slippageBps,
        legs,
        disclaimer:
          'Execution via 1Click. USD values are display-only; do not use for business logic.',
      }

      const oneClickTokens = await getOneClickTokenList()
      const tokenInfo = oneClickTokens.find(
        (t) => t.assetId === fundingToken.id,
      )
      quote.fundingTokenTransferAssetId =
        tokenInfo && tokenInfo.assetId.startsWith('1cs_v1:')
          ? tokenInfo.assetId
          : undefined

      const intentsAccountId = authIdentity.authHandleToIntentsUserId(
        input.userAddress,
        input.userChainType,
      )

      const { referral, deadlineMs } = getOneClickDefaults()
      const deadline = new Date(Date.now() + deadlineMs).toISOString()
      const appFees = getOneClickAppFees()
      const depositType = 'INTENTS' as const
      const refundType = 'INTENTS' as const
      const refundTo = intentsAccountId

      const quoteRequests = swapPlan.map((swapLeg) => ({
        dry: false,
        depositMode: 'SIMPLE',
        swapType: 'EXACT_INPUT',
        slippageTolerance: input.slippageBps,
        originAsset: swapLeg.fundingTokenId,
        depositType,
        destinationAsset: swapLeg.destinationAssetId,
        amount: swapLeg.amountBase.toString(),
        refundTo,
        refundType,
        recipient: intentsAccountId,
        recipientType: 'INTENTS',
        deadline,
        referral,
        ...(appFees ? { appFees } : {}),
        quoteWaitingTimeMs: 0,
      }))

      const quoteResponses = await Promise.all(
        quoteRequests.map((req) => oneClickQuote(req)),
      )

      for (const [idx, res] of quoteResponses.entries()) {
        const leg = quote.legs[idx]
        leg.spendAmountUsd = res.quote.amountInUsd
        leg.estimatedOutAmount = res.quote.amountOut
        leg.estimatedOutAmountFormatted = res.quote.amountOutFormatted
        leg.estimatedOutAmountUsd = res.quote.amountOutUsd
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
        intentsAccountId,
        swapLegs: quoteResponses.map((res, idx) => {
          const planned = swapPlan[idx]
          const destinationAssetId = planned.destinationAssetId
          const fundingTokenId = planned.fundingTokenId
          if (!destinationAssetId || !fundingTokenId) {
            throw new TRPCError({
              code: 'INTERNAL_SERVER_ERROR',
              message: 'Invalid bucket leg mapping',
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
            depositType,
            fundingTokenId,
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

      const saved = await upsertMockOrder(order)

      const deadlineTimestamp = Date.parse(deadline)
      const signingRequests = saved.swapLegs.map((leg, idx) => {
        const tokenId = leg.fundingTokenId ?? saved.quote.fundingTokenId
        const innerMessage = messageFactory.makeInnerTransferMessage({
          tokenDeltas: [[tokenId, BigInt(leg.amountIn)]],
          signerId: intentsAccountId,
          deadlineTimestamp,
          receiverId: leg.depositAddress,
        })
        const msg = messageFactory.makeSwapMessage({ innerMessage })

        switch (input.userChainType) {
          case 'evm':
            return {
              legIndex: idx,
              messageType: 'ERC191' as const,
              message: msg.ERC191.message,
            }
          case 'solana':
            return {
              legIndex: idx,
              messageType: 'SOLANA' as const,
              message: Buffer.from(msg.SOLANA.message).toString('base64'),
            }
          case 'near':
            return {
              legIndex: idx,
              messageType: 'NEP413' as const,
              message: msg.NEP413.message,
              recipient: msg.NEP413.recipient,
              nonce: Buffer.from(msg.NEP413.nonce).toString('base64'),
            }
          case 'webauthn':
            return {
              legIndex: idx,
              messageType: 'WEBAUTHN' as const,
              message: msg.WEBAUTHN.payload,
              challenge: Buffer.from(msg.WEBAUTHN.challenge).toString('base64'),
              payload: msg.WEBAUTHN.payload,
            }
        }
      })

      return { order: saved, signingRequests }
    }),

  exitInvestment: publicProcedure
    .input(
      z.object({
        orderId: z.string().min(1),
        exitToTokenId: z.string().min(1),
        slippageBps: z.number().int().min(0).max(2_000).default(50),
        userAddress: z.string().min(1),
        userChainType: z.enum(['evm', 'solana', 'near', 'webauthn']),
      }),
    )
    .mutation(async ({ input }) => {
      if (!isOneClickConfigured()) {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message:
            '1Click is not configured (missing ONECLICK_BASE_URL). Set it in app/.env.',
        })
      }

      const investmentOrder = await getMockOrder(input.orderId)
      if (!investmentOrder) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Order not found' })
      }

      if (investmentOrder.status !== 'SUCCESS') {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Only successful investments can be exited.',
        })
      }

      const intentsAccountId = authIdentity.authHandleToIntentsUserId(
        input.userAddress,
        input.userChainType,
      )

      if (intentsAccountId !== investmentOrder.intentsAccountId) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Connected wallet does not match the investment owner.',
        })
      }

      const exitToken = await getFundingTokenMeta(input.exitToTokenId)
      if (!exitToken) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Unsupported exit token (only USDC/USDT supported).',
        })
      }

      const sellPlan = investmentOrder.quote.legs
        .map((leg, idx) => {
          const rawAmountBase = leg.estimatedOutAmount
          if (!rawAmountBase) {
            throw new TRPCError({
              code: 'BAD_REQUEST',
              message:
                'Exit is not available for this investment (missing executed token amounts).',
            })
          }

          let amountBase: bigint
          try {
            amountBase = BigInt(rawAmountBase)
          } catch {
            throw new TRPCError({
              code: 'BAD_REQUEST',
              message:
                'Exit is not available for this investment (invalid token amount).',
            })
          }

          if (amountBase <= 0n) return null

          return {
            idx,
            originAssetId: leg.assetId,
            weightBps: leg.weightBps,
            token: leg.token,
            amountBase,
          }
        })
        .filter(Boolean) as Array<{
        idx: number
        originAssetId: string
        weightBps: number
        token?: { symbol: string; icon?: string }
        amountBase: bigint
      }>

      if (sellPlan.length === 0) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message:
            'Exit is not available for this investment (no non-zero legs).',
        })
      }

      const { referral, deadlineMs } = getOneClickDefaults()
      const deadline = new Date(Date.now() + deadlineMs).toISOString()
      const appFees = getOneClickAppFees()
      const depositType = 'INTENTS' as const
      const refundType = 'INTENTS' as const
      const refundTo = intentsAccountId

      const quoteRequests = sellPlan.map((leg) => ({
        dry: false,
        depositMode: 'SIMPLE',
        swapType: 'EXACT_INPUT',
        slippageTolerance: input.slippageBps,
        originAsset: leg.originAssetId,
        depositType,
        destinationAsset: exitToken.id,
        amount: leg.amountBase.toString(),
        refundTo,
        refundType,
        recipient: intentsAccountId,
        recipientType: 'INTENTS',
        deadline,
        referral,
        ...(appFees ? { appFees } : {}),
        quoteWaitingTimeMs: 0,
      }))

      const quoteResults = await Promise.all(
        quoteRequests.map(async (req, idx) => {
          const planned = sellPlan[idx]
          try {
            const res = await oneClickQuote(req)
            return { ok: true as const, planned, res }
          } catch (err) {
            return { ok: false as const, planned, err }
          }
        }),
      )

      const successfulQuotes = quoteResults.filter((r) => r.ok)
      const failedQuotes = quoteResults.filter((r) => !r.ok)

      const skippedQuotes = failedQuotes.filter((r) =>
        isOneClickBridgeAmountTooLowError(r.err),
      )
      const fatalQuotes = failedQuotes.filter(
        (r) => !isOneClickBridgeAmountTooLowError(r.err),
      )

      if (fatalQuotes.length > 0) {
        const err = fatalQuotes[0]?.err
        const msg =
          err instanceof Error
            ? sanitizeHttpErrorMessage(err.message)
            : String(err)
        throw new TRPCError({ code: 'BAD_REQUEST', message: msg })
      }

      if (successfulQuotes.length === 0) {
        const min =
          skippedQuotes[0]?.err instanceof Error
            ? parseOneClickBridgeMinAmount(skippedQuotes[0].err.message)
            : null
        const suffix = min ? ` (minimum: ${min})` : ''
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: `Exit amount is too low to bridge${suffix}.`,
        })
      }

      const filteredSellPlan = successfulQuotes.map((q) => q.planned)
      const quoteResponses = successfulQuotes.map((q) => q.res)
      const skippedLegCount = skippedQuotes.length

      const quote: QuotePreview = {
        basketId: investmentOrder.basketId,
        fundingTokenId: exitToken.id,
        fundingTokenTransferAssetId: undefined,
        fundingToken: {
          symbol: exitToken.symbol,
          icon: exitToken.icon,
        },
        kind: 'EXIT',
        exitForOrderId: investmentOrder.id,
        spendAmount: 'ALL',
        slippageBps: input.slippageBps,
        legs: filteredSellPlan.map((planLeg, idx) => {
          const res = quoteResponses[idx]
          return {
            assetId: planLeg.originAssetId,
            weightBps: planLeg.weightBps,
            spendAmount: res.quote.amountInFormatted,
            spendAmountUsd: res.quote.amountInUsd,
            estimatedOutAmount: res.quote.amountOut,
            estimatedOutAmountFormatted: res.quote.amountOutFormatted,
            estimatedOutAmountUsd: res.quote.amountOutUsd,
            minOutAmount: res.quote.minAmountOut,
            token: planLeg.token,
          }
        }),
        disclaimer: `Exit quote via 1Click. USD values are display-only; do not use for business logic.${
          skippedLegCount > 0
            ? ` Skipped ${skippedLegCount} small leg(s) below bridge minimum; dust remains in Intents.`
            : ''
        }`,
      }

      const now = new Date()
      const order: Order = {
        id: crypto.randomUUID(),
        basketId: investmentOrder.basketId,
        createdAt: now,
        updatedAt: now,
        status: 'PENDING_DEPOSIT',
        quote,
        intentsAccountId,
        swapLegs: quoteResponses.map((res, idx) => {
          const planned = filteredSellPlan[idx]
          const depositAddress = res.quote.depositAddress
          if (!depositAddress) {
            throw new TRPCError({
              code: 'INTERNAL_SERVER_ERROR',
              message:
                '1Click quote missing depositAddress (did you set dry=false?)',
            })
          }

          return {
            destinationAssetId: exitToken.id,
            depositAddress,
            depositMemo: res.quote.depositMemo,
            depositType,
            fundingTokenId: planned.originAssetId,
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

      const saved = await upsertMockOrder(order)

      const deadlineTimestamp = Date.parse(deadline)
      const signingRequests = saved.swapLegs.map((leg, idx) => {
        const tokenId = leg.fundingTokenId ?? saved.quote.fundingTokenId
        const innerMessage = messageFactory.makeInnerTransferMessage({
          tokenDeltas: [[tokenId, BigInt(leg.amountIn)]],
          signerId: intentsAccountId,
          deadlineTimestamp,
          receiverId: leg.depositAddress,
        })
        const msg = messageFactory.makeSwapMessage({ innerMessage })

        switch (input.userChainType) {
          case 'evm':
            return {
              legIndex: idx,
              messageType: 'ERC191' as const,
              message: msg.ERC191.message,
            }
          case 'solana':
            return {
              legIndex: idx,
              messageType: 'SOLANA' as const,
              message: Buffer.from(msg.SOLANA.message).toString('base64'),
            }
          case 'near':
            return {
              legIndex: idx,
              messageType: 'NEP413' as const,
              message: msg.NEP413.message,
              recipient: msg.NEP413.recipient,
              nonce: Buffer.from(msg.NEP413.nonce).toString('base64'),
            }
          case 'webauthn':
            return {
              legIndex: idx,
              messageType: 'WEBAUTHN' as const,
              message: msg.WEBAUTHN.payload,
              challenge: Buffer.from(msg.WEBAUTHN.challenge).toString('base64'),
              payload: msg.WEBAUTHN.payload,
            }
        }
      })

      return { order: saved, signingRequests }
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

      if (!isOneClickConfigured()) {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message:
            '1Click is not configured (missing ONECLICK_BASE_URL). Set it in app/.env.',
        })
      }

      if (!isOneClickOrder) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Order was not created via 1Click.',
        })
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
      if (!isOneClickConfigured()) {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message:
            '1Click is not configured (missing ONECLICK_BASE_URL). Set it in app/.env.',
        })
      }

      if (!isOneClickOrder) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Order was not created via 1Click.',
        })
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
            swapDetails: res.swapDetails,
          }
        }),
      )

      const swapLegs = existing.swapLegs.map((leg, idx) => {
        const next = {
          ...leg,
          status: statuses[idx]?.status ?? leg.status,
          updatedAt: statuses[idx]?.updatedAt ?? leg.updatedAt,
        }

        const details = statuses[idx]?.swapDetails
        if (details) next.swapDetails = details
        if (details?.amountIn) next.amountIn = details.amountIn
        if (details?.amountInFormatted) {
          next.amountInFormatted = details.amountInFormatted
        }
        if (details?.amountOutFormatted) {
          next.amountOutFormatted = details.amountOutFormatted
        }

        return next
      })

      const quoteLegs = existing.quote.legs.map((leg, idx) => {
        const details = statuses[idx]?.swapDetails
        const status = statuses[idx]?.status
        if (!details) return leg
        if (status !== 'SUCCESS') return leg

        const next = { ...leg }
        if (details.amountOut) next.estimatedOutAmount = details.amountOut
        if (details.amountOutFormatted) {
          next.estimatedOutAmountFormatted = details.amountOutFormatted
        }
        return next
      })

      const now = new Date()
      const next: Order = {
        ...existing,
        status: aggregateOrderStatus(swapLegs.map((l) => l.status)),
        quote: { ...existing.quote, legs: quoteLegs },
        swapLegs,
        updatedAt: now,
      }

      const saved = await upsertMockOrder(next)
      return await hydrateOrderDisplayMeta(saved)
    }),
} satisfies TRPCRouterRecord
