import { z } from 'zod'

import { publicProcedure } from '../init'

import type { TRPCRouterRecord } from '@trpc/server'

import {
  getWithdrawStatus,
  prepareWithdraw,
  previewWithdraw,
} from '@/server/services/withdrawFlow'
import { listWithdrawRouteTokens } from '@/server/services/withdrawRouteTokens'

const AmountSchema = z
  .string()
  .regex(/^\d+(\.\d+)?$/, 'Expected a decimal string')
  .refine((v) => Number(v) > 0, 'Amount must be > 0')

const UserChainTypeSchema = z.enum(['evm', 'solana', 'near', 'webauthn'])

export const withdrawRouter = {
  routeTokens: publicProcedure
    .input(
      z.object({
        originAssetId: z.string().min(1),
      }),
    )
    .query(async ({ input }) => {
      const tokens = await listWithdrawRouteTokens({
        originAssetId: input.originAssetId,
      })
      return { tokens }
    }),

  preview: publicProcedure
    .input(
      z.object({
        intentsAccountId: z.string().min(1),
        originAssetId: z.string().min(1),
        destinationAssetId: z.string().min(1),
        destinationChain: z.string().min(1).optional(),
        amount: AmountSchema,
        recipient: z.string().min(1),
        slippageBps: z.number().int().min(0).max(2_000).default(50),
      }),
    )
    .mutation(async ({ input }) => {
      return await previewWithdraw(input)
    }),

  prepare: publicProcedure
    .input(
      z.object({
        intentsAccountId: z.string().min(1),
        originAssetId: z.string().min(1),
        destinationAssetId: z.string().min(1),
        destinationChain: z.string().min(1).optional(),
        amount: AmountSchema,
        recipient: z.string().min(1),
        slippageBps: z.number().int().min(0).max(2_000).default(50),
        userAddress: z.string().min(1),
        userChainType: UserChainTypeSchema,
      }),
    )
    .mutation(async ({ input }) => {
      return await prepareWithdraw(input)
    }),

  status: publicProcedure
    .input(
      z.object({
        depositAddress: z.string().min(1),
        depositMemo: z.string().min(1).optional(),
      }),
    )
    .query(async ({ input }) => {
      return await getWithdrawStatus(input)
    }),
} satisfies TRPCRouterRecord
