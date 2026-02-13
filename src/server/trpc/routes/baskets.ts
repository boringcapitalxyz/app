import { TRPCError } from '@trpc/server'
import { z } from 'zod'

import { protectedProcedure, publicProcedure } from '../init'

import type { TRPCRouterRecord } from '@trpc/server'

import type { Basket, BasketComparison, Token } from '@/shared/domain/types'
import { BasketComponentSchema } from '@/shared/domain/types'
import { getTokenIconSrc } from '@/shared/domain/tokenIcons'
import { getFundingTokens } from '@/server/services/fundingTokens'
import { getBasketComparison } from '@/server/services/marketData'
import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import { getIntentTokenMetadata } from '@/server/services/tokenMetadata'
import { getBasketComponentMarketStatsByAssetId } from '@/server/services/basketComponentMarketStats'
import { getTokenDisplayByAssetIds } from '@/server/services/tokenDisplay'
import {
  createBasket,
  getBasketById,
  listBaskets,
} from '@/server/store/baskets'
import {
  ONECLICK_NOT_CONFIGURED_MESSAGE,
  isOneClickConfigured,
} from '@/server/utils/oneclick'

const BasketCompareRangeSchema = z.enum(['1d', '7d', '1m', '3m', '1y'])
const BasketCreateBenchmarkIds = ['bitcoin', 'sp500', 'gold'] as const

const BasketCreateComponentSchema = z.object({
  assetId: z.string().min(1),
  weightBps: z.number().int().min(1).max(10_000),
})

type BasketComponentTokenOption = {
  id: string
  symbol: string
  blockchain: string
  icon?: string
}

async function listBasketComponentTokens(): Promise<
  Array<BasketComponentTokenOption>
> {
  if (!isOneClickConfigured()) {
    throw new TRPCError({
      code: 'PRECONDITION_FAILED',
      message: ONECLICK_NOT_CONFIGURED_MESSAGE,
    })
  }

  const oneClickTokens = await getOneClickTokenList()
  const metaById = await getIntentTokenMetadata(
    oneClickTokens.map((t) => t.assetId),
  )

  return oneClickTokens
    .map((t) => {
      const meta = metaById.get(t.assetId)
      return {
        id: t.assetId,
        symbol: t.symbol,
        blockchain: t.blockchain,
        icon: getTokenIconSrc(t.assetId) ?? meta?.icon,
      }
    })
    .sort((a, b) => a.symbol.localeCompare(b.symbol))
}

async function enrichBasketsWithComponentMetadata(
  baskets: Array<Basket>,
): Promise<Array<Basket>> {
  const componentIds = baskets.flatMap((b) =>
    b.components.map((c) => c.assetId),
  )
  const [tokenById, marketStatsByAssetId] = await Promise.all([
    getTokenDisplayByAssetIds(componentIds),
    getBasketComponentMarketStatsByAssetId(componentIds),
  ])

  return baskets.map((b) => ({
    ...b,
    components: b.components.map((c) => {
      const token = tokenById.get(c.assetId)
      const stats = marketStatsByAssetId.get(c.assetId)
      return {
        ...c,
        ...(token ? { token } : {}),
        ...(stats ?? {}),
      }
    }),
  }))
}

export const basketsRouter = {
  list: publicProcedure.query(async () => {
    const baskets = await listBaskets()
    return await enrichBasketsWithComponentMetadata(baskets)
  }),

  listByOwner: publicProcedure
    .input(z.object({ ownerAccountId: z.string().min(1) }))
    .query(async ({ input }) => {
      const baskets = await listBaskets({
        ownerAccountId: input.ownerAccountId,
      })
      return await enrichBasketsWithComponentMetadata(baskets)
    }),

  componentTokens: publicProcedure.query(async () => {
    return await listBasketComponentTokens()
  }),

  create: protectedProcedure
    .input(
      z.object({
        id: z.string().min(1),
        name: z.string().min(1),
        description: z.string().trim().optional().default(''),
        components: z.array(BasketCreateComponentSchema).min(1).max(32),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const existing = await getBasketById(input.id)
      if (existing) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: 'Bucket id already exists',
        })
      }

      const uniqueComponents = new Set(input.components.map((c) => c.assetId))
      if (uniqueComponents.size !== input.components.length) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Duplicate bucket components',
        })
      }

      const totalWeightBps = input.components.reduce(
        (sum, c) => sum + c.weightBps,
        0,
      )
      if (totalWeightBps !== 10_000) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Bucket weights must sum to 10,000 bps',
        })
      }

      return await createBasket({
        id: input.id,
        ownerAccountId: ctx.session.intentsUserId,
        name: input.name,
        description: input.description,
        riskTag: 'custom',
        benchmarkIds: Array.from(BasketCreateBenchmarkIds),
        components: input.components.map((c) => ({
          assetId: c.assetId,
          weightBps: c.weightBps,
        })),
      })
    }),

  get: publicProcedure
    .input(z.object({ id: z.string().min(1) }))
    .query(async ({ input }) => {
      const record = await getBasketById(input.id)
      if (!record) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Bucket not found' })
      }

      const basket = record.basket
      const componentIds = basket.components.map((c) => c.assetId)
      const [tokenById, marketStatsByAssetId] = await Promise.all([
        getTokenDisplayByAssetIds(componentIds),
        getBasketComponentMarketStatsByAssetId(componentIds),
      ])
      const enrichedBasket: Basket = {
        ...basket,
        components: basket.components.map((c) => {
          const token = tokenById.get(c.assetId)
          const stats = marketStatsByAssetId.get(c.assetId)
          return {
            ...c,
            ...(token ? { token } : {}),
            ...(stats ?? {}),
          }
        }),
      }

      return {
        basket: enrichedBasket,
        pageConfig: record.pageConfig,
        fundingTokens: await getFundingTokens(),
      } satisfies {
        basket: Basket
        pageConfig: {
          compareDays: number
          defaultFundingTokenId?: string
          defaultSpendAmount: string
          defaultSlippageBps: number
        }
        fundingTokens: Array<Token>
      }
    }),

  compare: publicProcedure
    .input(
      z.object({
        id: z.string().min(1),
        range: BasketCompareRangeSchema.default('1y'),
        components: z.array(BasketComponentSchema).min(1).optional(),
      }),
    )
    .query(async ({ input }) => {
      const record = await getBasketById(input.id)
      if (!record) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Bucket not found' })
      }

      const basket = record.basket
      const baseIds = basket.components.map((c) => c.assetId)
      const baseIdSet = new Set(baseIds)

      const override = input.components
      const customComponents = override
        ? (() => {
            const overrideIds = override.map((c) => c.assetId)
            const overrideIdSet = new Set(overrideIds)

            const duplicates =
              overrideIds.length !== overrideIdSet.size
                ? overrideIds.filter(
                    (id, idx) => overrideIds.indexOf(id) !== idx,
                  )
                : []
            if (duplicates.length > 0) {
              throw new TRPCError({
                code: 'BAD_REQUEST',
                message: `Duplicate components: ${Array.from(
                  new Set(duplicates),
                ).join(', ')}`,
              })
            }

            const missing = baseIds.filter((id) => !overrideIdSet.has(id))
            const extra = overrideIds.filter((id) => !baseIdSet.has(id))
            if (missing.length > 0 || extra.length > 0) {
              throw new TRPCError({
                code: 'BAD_REQUEST',
                message: `Custom components must match bucket constituents. Missing: ${
                  missing.join(', ') || 'none'
                }, extra: ${extra.join(', ') || 'none'}`,
              })
            }

            const weightById = new Map(
              override.map((c) => [c.assetId, c.weightBps] as const),
            )
            return basket.components.map((c) => ({
              ...c,
              weightBps: weightById.get(c.assetId) ?? c.weightBps,
            }))
          })()
        : null

      const { days, interval } = (() => {
        switch (input.range) {
          case '1d':
            return { days: 1, interval: 'hour' as const }
          case '7d':
            return { days: 7, interval: 'day' as const }
          case '1m':
            return { days: 30, interval: 'day' as const }
          case '3m':
            return { days: 90, interval: 'day' as const }
          case '1y':
            return { days: 365, interval: 'day' as const }
        }
      })()

      const res = await getBasketComparison({
        basket: customComponents
          ? { ...basket, components: customComponents }
          : basket,
        days,
        interval,
      })
      return {
        basketId: basket.id,
        range: input.range,
        days: res.days,
        interval: res.interval,
        basket: res.basket,
        componentSeries: res.componentSeries,
        benchmarks: res.benchmarks,
      } satisfies BasketComparison
    }),
} satisfies TRPCRouterRecord
