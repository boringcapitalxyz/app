import { z } from 'zod'

import { publicProcedure } from '../init'
import type { TRPCRouterRecord } from '@trpc/server'

import {
  applyAppErrorContext,
  createAppError,
  isAppError,
  serializePublicError,
} from '@/server/lib/errors/appError'
import { logAppError } from '@/server/lib/errors/logAppError'
import { normalizeUnknownError } from '@/server/lib/errors/normalizeUnknownError'
import {
  NEP141_PREFIX,
  NEP245_PREFIX,
  getIntentsBalances,
  getIntentsOwnedTokenIds,
  getNearBalanceYocto,
  getNep141Balance,
  getNep245Balance,
  parseNep245AssetId,
} from '@/server/services/wallet'
import { getIntentsTokenMetaByIds } from '@/server/services/intentsTokenMeta'

function toWalletPublicError(args: {
  error: unknown
  requestId: string
  path: string
  entityId: string
  input: unknown
  fallback?: {
    domain: 'WALLET'
    reason: 'ASSET_ID_INVALID' | 'BALANCE_QUERY_FAILED'
  }
}) {
  const appError = isAppError(args.error)
    ? applyAppErrorContext(args.error, {
        requestId: args.requestId,
        path: args.path,
        input: args.input,
      })
    : normalizeUnknownError({
        error: args.error,
        requestId: args.requestId,
        path: args.path,
        input: args.input,
        fallback: args.fallback,
      })

  if (!appError.appError.debug.entityId) {
    appError.appError.debug.entityId = args.entityId
  }
  if (!appError.internalDebug.entityId) {
    appError.internalDebug.entityId = args.entityId
  }

  logAppError(appError)
  return serializePublicError(appError)
}

export const walletRouter = {
  getBalances: publicProcedure
    .input(
      z.object({
        accountId: z.string().min(1),
        assetIds: z.array(z.string().min(1)).min(1).max(20),
      }),
    )
    .query(async ({ ctx, input }) => {
      const balances: Record<string, string> = {}
      const errors: Array<{
        assetId: string
        error: ReturnType<typeof serializePublicError>
      }> = []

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
              error: toWalletPublicError({
                error: createAppError({
                  domain: 'WALLET',
                  reason: 'ASSET_ID_INVALID',
                  userMessage:
                    'This balance asset is not supported by the wallet lookup.',
                  internalDebug: {
                    entityId: assetId,
                    input: {
                      assetId,
                      accountId: input.accountId,
                    },
                  },
                }),
                requestId: ctx.requestId,
                path: 'wallet.getBalances',
                entityId: assetId,
                input,
                fallback: {
                  domain: 'WALLET',
                  reason: 'ASSET_ID_INVALID',
                },
              }),
            })
          } catch (err) {
            balances[assetId] = '0'
            errors.push({
              assetId,
              error: toWalletPublicError({
                error: err,
                requestId: ctx.requestId,
                path: 'wallet.getBalances',
                entityId: assetId,
                input,
                fallback: {
                  domain: 'WALLET',
                  reason: 'BALANCE_QUERY_FAILED',
                },
              }),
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
    .query(async ({ ctx, input }) => {
      const result = await getIntentsBalances({
        intentsAccountId: input.intentsAccountId,
        tokenIds: [input.tokenId],
        concurrency: 1,
      })
      const tokenError = result.errors.find(
        (error) => error.tokenId === input.tokenId,
      )
      return {
        balance: result.balances[input.tokenId] ?? '0',
        ...(tokenError
          ? {
              error: toWalletPublicError({
                error: tokenError.error,
                requestId: ctx.requestId,
                path: 'wallet.getIntentsTokenBalance',
                entityId: input.tokenId,
                input,
              }),
            }
          : {}),
      }
    }),

  getIntentsTokenBalances: publicProcedure
    .input(
      z.object({
        intentsAccountId: z.string().min(1),
        tokenIds: z.array(z.string().min(1)).min(1).max(50),
      }),
    )
    .query(async ({ ctx, input }) => {
      const result = await getIntentsBalances({
        intentsAccountId: input.intentsAccountId,
        tokenIds: input.tokenIds,
        concurrency: 10,
      })

      return {
        balances: result.balances,
        errors: result.errors.map((error) => ({
          tokenId: error.tokenId,
          error: toWalletPublicError({
            error: error.error,
            requestId: ctx.requestId,
            path: 'wallet.getIntentsTokenBalances',
            entityId: error.tokenId,
            input,
          }),
        })),
      }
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
