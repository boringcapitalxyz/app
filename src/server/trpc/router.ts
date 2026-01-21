import { TRPCError } from '@trpc/server'
import { z } from 'zod'

import { createTRPCRouter, publicProcedure } from './init'

import type { TRPCRouterRecord } from '@trpc/server'
import type {
  Basket,
  BasketComparison,
  Order,
  OrderStatus,
  QuoteLeg,
  QuotePreview,
  Token,
} from '@/shared/domain/types'

import { mockBaskets, mockFundingTokens } from '@/server/mocks/catalog'
import {
  getMockHoldings,
  getMockPnL,
} from '@/server/mocks/portfolio'
import {
  createMockOrder,
  getMockOrder,
  pollMockOrderStatus,
  submitMockDepositTx,
  upsertMockOrder,
} from '@/server/store/memory'
import { getServerEnv } from '@/server/env'
import {
  oneClickQuote,
  oneClickStatus,
  oneClickSubmitDepositTx,
  oneClickTokens,
} from '@/server/integrations/oneclick'
import { fastNearMainnetRpc } from '@/server/integrations/fastnear'
import { decimalToBaseUnits, formatBaseUnits } from '@/shared/domain/units'
import { INTENTS_CONTRACT_ID } from '@/shared/near/constants'
import {
  getBasketComparison,
  getPortfolioBenchmarks,
} from '@/server/services/marketData'

const AmountSchema = z
  .string()
  .regex(/^\d+(\.\d+)?$/, 'Expected a decimal string')
  .refine((v) => Number(v) > 0, 'Amount must be > 0')

const ONECLICK_FALLBACK_INTENTS_ACCOUNT = 'pikespeak.near'
const ONECLICK_FALLBACK_REFERRAL = 'pikespeak'
const ONECLICK_FALLBACK_DEADLINE_MS = 30 * 60 * 1000

const NEP141_PREFIX = 'nep141:'

function encodeArgsBase64(args: unknown): string {
  return Buffer.from(JSON.stringify(args)).toString('base64')
}

function decodeJsonFromBytes(bytes: Array<number>): unknown {
  const text = Buffer.from(bytes).toString('utf-8')
  return JSON.parse(text)
}

async function getNearBalanceYocto(accountId: string): Promise<string> {
  const res = (await fastNearMainnetRpc('query', {
    request_type: 'view_account',
    finality: 'final',
    account_id: accountId,
  })) as { amount?: string }

  if (!res.amount) throw new Error('Malformed view_account response')
  return res.amount
}

async function getNep141Balance(
  contractId: string,
  accountId: string,
): Promise<string> {
  const res = (await fastNearMainnetRpc('query', {
    request_type: 'call_function',
    finality: 'final',
    account_id: contractId,
    method_name: 'ft_balance_of',
    args_base64: encodeArgsBase64({ account_id: accountId }),
  })) as { result?: Array<number> }

  if (!Array.isArray(res.result)) throw new Error('Malformed call_function response')
  const decoded = decodeJsonFromBytes(res.result)
  if (typeof decoded === 'string') return decoded
  if (typeof decoded === 'number') return String(decoded)
  throw new Error('Unexpected ft_balance_of return type')
}

async function getIntentsBalance(
  intentsAccountId: string,
  tokenId: string,
): Promise<string> {
  const res = (await fastNearMainnetRpc('query', {
    request_type: 'call_function',
    finality: 'final',
    account_id: INTENTS_CONTRACT_ID,
    method_name: 'mt_balance_of',
    args_base64: encodeArgsBase64({
      account_id: intentsAccountId,
      token_id: tokenId,
    }),
  })) as { result?: Array<number> }

  if (!Array.isArray(res.result)) throw new Error('Malformed call_function response')
  const decoded = decodeJsonFromBytes(res.result)
  if (typeof decoded === 'string') return decoded
  if (typeof decoded === 'number') return String(decoded)
  throw new Error('Unexpected mt_balance_of return type')
}

function isOneClickConfigured(): boolean {
  if (import.meta.env.MODE === 'e2e') return false

  const disabled = process.env.ONECLICK_DISABLED
  if (
    disabled &&
    disabled !== '0' &&
    disabled.toLowerCase() !== 'false' &&
    disabled.toLowerCase() !== 'no'
  ) {
    return false
  }
  const env = getServerEnv()
  return Boolean(env.ONECLICK_BASE_URL && env.ONECLICK_API_KEY)
}

function getOneClickDefaults() {
  const env = getServerEnv()
  return {
    intentsAccount: env.ONECLICK_INTENTS_ACCOUNT ?? ONECLICK_FALLBACK_INTENTS_ACCOUNT,
    referral: env.ONECLICK_REFERRAL ?? ONECLICK_FALLBACK_REFERRAL,
    deadlineMs: env.ONECLICK_DEADLINE_MS ?? ONECLICK_FALLBACK_DEADLINE_MS,
  }
}

async function getFundingTokens(): Promise<Array<Token>> {
  if (!isOneClickConfigured()) {
    return mockFundingTokens
  }

  const oneClickTokenList = await oneClickTokens()
  const byId = new Map(oneClickTokenList.map((t) => [t.assetId, t]))

  return mockFundingTokens.map((t) => {
    const live = byId.get(t.id)
    if (!live) return t

    return {
      id: live.assetId,
      symbol: live.symbol,
      name: live.symbol,
      decimals: live.decimals,
    }
  })
}

async function getFundingTokenMeta(id: string): Promise<Token | undefined> {
  const fundingTokens = await getFundingTokens()
  return fundingTokens.find((t) => t.id === id)
}

function allocateByWeightBps(totalBase: bigint, weightsBps: Array<number>) {
  const allocations = weightsBps.map(
    (w) => (totalBase * BigInt(w)) / 10_000n,
  )

  const allocatedSum = allocations.reduce((sum, n) => sum + n, 0n)
  const remainder = totalBase - allocatedSum
  if (remainder !== 0n && allocations.length > 0) {
    allocations[0] = allocations[0] + remainder
  }

  return allocations
}

function aggregateOrderStatus(statuses: Array<OrderStatus>): OrderStatus {
  if (statuses.includes('FAILED')) return 'FAILED'
  if (statuses.includes('REFUNDED')) return 'REFUNDED'
  if (statuses.includes('INCOMPLETE_DEPOSIT')) return 'INCOMPLETE_DEPOSIT'

  if (statuses.length > 0 && statuses.every((s) => s === 'SUCCESS')) {
    return 'SUCCESS'
  }

  if (statuses.includes('PROCESSING')) return 'PROCESSING'
  if (statuses.includes('KNOWN_DEPOSIT_TX')) return 'KNOWN_DEPOSIT_TX'

  return 'PENDING_DEPOSIT'
}

const basketsRouter = {
  list: publicProcedure.query(() => {
    return mockBaskets
  }),

  get: publicProcedure
    .input(z.object({ id: z.string().min(1) }))
    .query(async ({ input }) => {
      const basket = mockBaskets.find((b) => b.id === input.id)
      if (!basket) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Basket not found' })
      }

      return {
        basket,
        fundingTokens: await getFundingTokens(),
      } satisfies { basket: Basket; fundingTokens: Array<Token> }
    }),

  compare: publicProcedure
    .input(
      z.object({
        id: z.string().min(1),
        days: z.number().int().min(1).max(365).default(365),
      }),
    )
    .query(async ({ input }) => {
      const basket = mockBaskets.find((b) => b.id === input.id)
      if (!basket) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Basket not found' })
      }

      const res = await getBasketComparison({ basket, days: input.days })
      return {
        basketId: basket.id,
        days: res.days,
        basket: res.basket,
        benchmarks: res.benchmarks,
      } satisfies BasketComparison
    }),
} satisfies TRPCRouterRecord

const ordersRouter = {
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
      const basket = mockBaskets.find((b) => b.id === input.basketId)
      if (!basket) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Basket not found' })
      }

      const fundingToken = await getFundingTokenMeta(input.fundingTokenId)
      if (!fundingToken) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Unsupported funding token',
        })
      }

      const totalBase = decimalToBaseUnits(
        input.spendAmount,
        fundingToken.decimals,
      )
      const allocationsBase = allocateByWeightBps(
        totalBase,
        basket.components.map((c) => c.weightBps),
      )

      const legs: Array<QuoteLeg> = basket.components.map((c, idx) => {
        const base = allocationsBase[idx] ?? 0n
        return {
          assetId: c.assetId,
          weightBps: c.weightBps,
          spendAmount: formatBaseUnits(base, fundingToken.decimals),
        }
      })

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
        spendAmount: input.spendAmount,
        slippageBps: input.slippageBps,
        legs,
        disclaimer:
          isOneClickConfigured()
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
      }),
    )
    .mutation(async ({ input }) => {
      const basket = mockBaskets.find((b) => b.id === input.basketId)
      if (!basket) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Basket not found' })
      }

      const fundingToken = await getFundingTokenMeta(input.fundingTokenId)
      if (!fundingToken) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Unsupported funding token',
        })
      }

      const totalBase = decimalToBaseUnits(
        input.spendAmount,
        fundingToken.decimals,
      )
      const allocationsBase = allocateByWeightBps(
        totalBase,
        basket.components.map((c) => c.weightBps),
      )

      const legs: Array<QuoteLeg> = basket.components.map((c, idx) => ({
        assetId: c.assetId,
        weightBps: c.weightBps,
        spendAmount: formatBaseUnits(
          allocationsBase[idx] ?? 0n,
          fundingToken.decimals,
        ),
      }))

      const quote: QuotePreview = {
        basketId: basket.id,
        fundingTokenId: fundingToken.id,
        spendAmount: input.spendAmount,
        slippageBps: input.slippageBps,
        legs,
        disclaimer:
          isOneClickConfigured()
            ? 'Execution via 1Click. USD values are display-only; do not use for business logic.'
            : 'USD values are display-only; do not use for business logic.',
      }

      if (!isOneClickConfigured()) {
        return createMockOrder({
          basketId: basket.id,
          quote,
          intentsAccountId: input.intentsAccountId,
        })
      }

      if (!input.intentsAccountId) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Connect your NEAR wallet to execute via Intents.',
        })
      }

      const { referral, deadlineMs } = getOneClickDefaults()
      const deadline = new Date(Date.now() + deadlineMs).toISOString()

      const quoteResponses = await Promise.all(
        basket.components.map((component, idx) =>
          oneClickQuote({
            dry: false,
            depositMode: 'SIMPLE',
            swapType: 'EXACT_INPUT',
            slippageTolerance: input.slippageBps,
            originAsset: input.fundingTokenId,
            depositType: 'INTENTS',
            destinationAsset: component.assetId,
            amount: (allocationsBase[idx] ?? 0n).toString(),
            refundTo: input.intentsAccountId,
            refundType: 'INTENTS',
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
            amountIn: res.quote.amountIn,
            amountInFormatted: res.quote.amountInFormatted,
            minAmountOut: res.quote.minAmountOut,
            amountOutFormatted: res.quote.amountOutFormatted,
            status: 'PENDING_DEPOSIT',
            correlationId: res.correlationId,
            signature: res.signature,
          }
        }),
      }

      return upsertMockOrder(order)
    }),

  submitDepositTx: publicProcedure
    .input(
      z.object({
        orderId: z.string().min(1),
        txHash: z.string().min(1),
      }),
    )
    .mutation(async ({ input }) => {
      const existing = getMockOrder(input.orderId)
      if (!existing) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Order not found' })
      }

      const isOneClickOrder = existing.swapLegs.some((l) => l.correlationId)

      if (!isOneClickConfigured() || !isOneClickOrder) {
        const next = submitMockDepositTx({
          orderId: input.orderId,
          txHash: input.txHash,
        })
        if (!next) {
          throw new TRPCError({ code: 'NOT_FOUND', message: 'Order not found' })
        }
        return next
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

      return upsertMockOrder(next)
    }),

  pollStatus: publicProcedure
    .input(z.object({ orderId: z.string().min(1) }))
    .query(async ({ input }) => {
      const existing = getMockOrder(input.orderId)
      if (!existing) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Order not found' })
      }

      const isOneClickOrder = existing.swapLegs.some((l) => l.correlationId)
      if (!isOneClickConfigured() || !isOneClickOrder) {
        const next = pollMockOrderStatus(input.orderId)
        if (!next) {
          throw new TRPCError({ code: 'NOT_FOUND', message: 'Order not found' })
        }
        return next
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

      return upsertMockOrder(next)
    }),
} satisfies TRPCRouterRecord

const portfolioRouter = {
  getHoldings: publicProcedure.query(() => getMockHoldings()),
  getPnL: publicProcedure.query(() => getMockPnL()),
  getBenchmarks: publicProcedure.query(() => getPortfolioBenchmarks()),
} satisfies TRPCRouterRecord

const walletRouter = {
  getBalances: publicProcedure
    .input(
      z.object({
        accountId: z.string().min(1),
        assetIds: z.array(z.string().min(1)).min(1).max(20),
      }),
    )
    .query(async ({ input }) => {
      const balances: Record<string, string> = {}
      const errors: Array<{ assetId: string; message: string }> = []

      const uniqueAssetIds = Array.from(new Set(input.assetIds))

      await Promise.all(
        uniqueAssetIds.map(async (assetId) => {
          try {
            if (assetId === 'near') {
              balances[assetId] = await getNearBalanceYocto(input.accountId)
              return
            }

            if (assetId.startsWith(NEP141_PREFIX)) {
              const contractId = assetId.slice(NEP141_PREFIX.length)
              balances[assetId] = await getNep141Balance(contractId, input.accountId)
              return
            }

            balances[assetId] = '0'
            errors.push({
              assetId,
              message: 'Unsupported asset ID (only `near` and `nep141:*` supported)',
            })
          } catch (err) {
            balances[assetId] = '0'
            errors.push({
              assetId,
              message: err instanceof Error ? err.message : String(err),
            })
          }
        }),
      )

      return { balances, errors }
    }),

  getIntentsTokenBalance: publicProcedure
    .input(
      z.object({
        intentsAccountId: z.string().min(1),
        tokenId: z.string().min(1),
      }),
    )
    .query(async ({ input }) => {
      try {
        const balance = await getIntentsBalance(input.intentsAccountId, input.tokenId)
        return { balance }
      } catch (err) {
        return {
          balance: '0',
          error: err instanceof Error ? err.message : String(err),
        }
      }
    }),
} satisfies TRPCRouterRecord

export const trpcRouter = createTRPCRouter({
  baskets: basketsRouter,
  orders: ordersRouter,
  portfolio: portfolioRouter,
  wallet: walletRouter,
})

export type TRPCRouter = typeof trpcRouter
