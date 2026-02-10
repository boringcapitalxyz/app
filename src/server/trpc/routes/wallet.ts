import { z } from 'zod'

import { publicProcedure } from '../init'
import type { TRPCRouterRecord } from '@trpc/server'

import {
  NEP141_PREFIX,
  NEP245_PREFIX,
  getIntentsBalance,
  getIntentsBalances,
  getIntentsOwnedTokenIds,
  getNearBalanceYocto,
  getNep141Balance,
  getNep245Balance,
  parseNep245AssetId,
} from '@/server/services/wallet'
import { getIntentsTokenMetaByIds } from '@/server/services/intentsTokenMeta'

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

            if (assetId.startsWith(NEP245_PREFIX)) {
              const [contractId, tokenId] = parseNep245AssetId(assetId)
              balances[assetId] = await getNep245Balance(
                contractId,
                tokenId,
                input.accountId,
              )
              return
            }

            balances[assetId] = '0'
            errors.push({
              assetId,
              message:
                'Unsupported asset ID (only `near`, `nep141:*`, and `nep245:*` supported)',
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

  getIntentsTokenBalances: publicProcedure
    .input(
      z.object({
        intentsAccountId: z.string().min(1),
        tokenIds: z.array(z.string().min(1)).min(1).max(50),
      }),
    )
    .query(async ({ input }) => {
      return await getIntentsBalances({
        intentsAccountId: input.intentsAccountId,
        tokenIds: input.tokenIds,
        concurrency: 10,
      })
    }),

  getIntentsOwnedTokenIds: publicProcedure
    .input(
      z.object({
        intentsAccountId: z.string().min(1),
        limit: z.number().int().min(1).max(2000).optional(),
      }),
    )
    .query(async ({ input }) => {
      const tokenIds = await getIntentsOwnedTokenIds({
        intentsAccountId: input.intentsAccountId,
        limit: input.limit,
      })
      return { tokenIds }
    }),

  getIntentsTokensMeta: publicProcedure
    .input(
      z.object({
        tokenIds: z.array(z.string().min(1)).min(1).max(500),
      }),
    )
    .query(async ({ input }) => {
      const unique = Array.from(new Set(input.tokenIds))
      const tokens = await getIntentsTokenMetaByIds(unique)
      return { tokens }
    }),
} satisfies TRPCRouterRecord
