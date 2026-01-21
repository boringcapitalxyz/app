import { z } from 'zod'

import type { TRPCRouterRecord } from '@trpc/server'

import { publicProcedure } from '../init'
import {
  NEP141_PREFIX,
  getNearBalanceYocto,
  getNep141Balance,
  getIntentsBalance,
} from '@/server/services/wallet'

export const walletRouter = {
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
              balances[assetId] = await getNep141Balance(
                contractId,
                input.accountId,
              )
              return
            }

            balances[assetId] = '0'
            errors.push({
              assetId,
              message:
                'Unsupported asset ID (only `near` and `nep141:*` supported)',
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
        const balance = await getIntentsBalance(
          input.intentsAccountId,
          input.tokenId,
        )
        return { balance }
      } catch (err) {
        return {
          balance: '0',
          error: err instanceof Error ? err.message : String(err),
        }
      }
    }),
} satisfies TRPCRouterRecord
