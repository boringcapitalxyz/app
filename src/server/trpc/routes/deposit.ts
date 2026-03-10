import { z } from 'zod'

import { publicProcedure } from '../init'
import type { TRPCRouterRecord } from '@trpc/server'

import {
  oneClickQuote,
  oneClickStatus,
  oneClickSubmitDepositTx,
} from '@/server/integrations/oneclick'
import { getOneClickQuoteAmountFailure } from '@/server/integrations/oneclickErrors'
import { createAppError, createFieldError } from '@/server/lib/errors/appError'
import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import { getIntentTokenMetadata } from '@/server/services/tokenMetadata'
import {
  ONECLICK_NOT_CONFIGURED_MESSAGE,
  getOneClickAppFees,
  getOneClickDeadlineIso,
  getOneClickDefaults,
  isOneClickConfigured,
  normalizeOneClickChainSlug,
} from '@/server/utils/oneclick'
import { getTokenIconSrc } from '@/shared/domain/tokenIcons'
import { HTTPError } from '@/server/lib/http'
import { decimalToBaseUnits, formatBaseUnits } from '@/shared/domain/units'

const AmountSchema = z
  .string()
  .regex(/^\d+(\.\d+)?$/, 'Expected a decimal string')
  .refine((v) => Number(v) > 0, 'Amount must be > 0')

const DepositTypeSchema = z.enum(['INTENTS', 'ORIGIN_CHAIN'])

const ALLOWED_DEPOSIT_SYMBOLS = new Set(['USDC', 'USDT'])

const EVM_DEPOSIT_CHAINS = new Set([
  'eth',
  'base',
  'arb',
  'op',
  'bsc',
  'pol',
  'avax',
  'gnosis',
])

function isAllowedDepositSymbol(symbol: string): boolean {
  return ALLOWED_DEPOSIT_SYMBOLS.has(symbol.trim().toUpperCase())
}

function ensureOneClickConfigured(): void {
  if (!isOneClickConfigured()) {
    throw createAppError({
      domain: 'CONFIG',
      reason: 'ONECLICK_NOT_CONFIGURED',
      userMessage: ONECLICK_NOT_CONFIGURED_MESSAGE,
    })
  }
}

function createDepositFieldError(args: {
  field:
    | 'originAssetId'
    | 'destinationAssetId'
    | 'amount'
    | 'intentsAccountId'
    | 'fundingWalletAddress'
  reason: 'FIELD_INVALID' | 'FIELD_REQUIRED' | 'AMOUNT_NON_POSITIVE'
  message: string
}) {
  return createFieldError({
    field: args.field,
    reason: args.reason,
    message: args.message,
  })
}

function createDepositAssetUnsupportedError(args: {
  field: 'originAssetId' | 'destinationAssetId'
  userMessage: string
}) {
  return createAppError({
    domain: 'DEPOSIT',
    reason: 'TRANSFER_ASSET_UNSUPPORTED',
    debug: {
      fieldErrors: [
        createDepositFieldError({
          field: args.field,
          reason: 'FIELD_INVALID',
          message: args.userMessage,
        }),
      ],
    },
  })
}

function buildTransferAssetId(input: {
  assetId: string
  blockchain: string
  contractAddress?: string
}): string | undefined {
  if (input.assetId.startsWith('1cs_v1:')) return input.assetId

  const chain = normalizeOneClickChainSlug(input.blockchain)

  if (chain === 'near') {
    const nep141Prefix = 'nep141:'
    if (input.assetId.startsWith(nep141Prefix)) {
      return `1cs_v1:near:nep141:${input.assetId.slice(nep141Prefix.length)}`
    }
    if (input.contractAddress) {
      return `1cs_v1:near:nep141:${input.contractAddress}`
    }
    return undefined
  }

  if (chain === 'sol') {
    const mint =
      input.contractAddress ??
      input.assetId.match(/^spl:(?<mint>[1-9A-HJ-NP-Za-km-z]+)$/)?.groups
        ?.mint ??
      input.assetId.match(/^sol:spl:(?<mint>[1-9A-HJ-NP-Za-km-z]+)$/)?.groups
        ?.mint
    if (!mint) return undefined
    return `1cs_v1:sol:spl:${mint}`
  }

  if (!EVM_DEPOSIT_CHAINS.has(chain)) return undefined

  const contract =
    input.contractAddress ??
    input.assetId.match(/(?:^|\/)erc20:(?<contract>0x[0-9a-fA-F]{40})$/)?.groups
      ?.contract
  if (!contract) return undefined
  return `1cs_v1:${chain}:erc20:${contract}`
}

function isEvmAddress(value: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(value.trim())
}

type DepositTokenOption = {
  id: string
  symbol: string
  decimals: number
  blockchain: string
  priceUsd?: number
  contractAddress?: string
  icon?: string
  transferAssetId?: string
}

async function listDepositTokens(): Promise<Array<DepositTokenOption>> {
  ensureOneClickConfigured()

  const oneClickTokens = await getOneClickTokenList()
  const allowed = oneClickTokens.filter((t) => isAllowedDepositSymbol(t.symbol))

  const metaById = await getIntentTokenMetadata(allowed.map((t) => t.assetId))

  const out: Array<DepositTokenOption> = []
  for (const t of allowed) {
    const blockchain = normalizeOneClickChainSlug(t.blockchain)
    const transferAssetId = buildTransferAssetId({
      assetId: t.assetId,
      blockchain,
      contractAddress: t.contractAddress,
    })

    const meta = metaById.get(t.assetId)
    out.push({
      id: t.assetId,
      symbol: meta?.symbol ?? t.symbol,
      decimals: t.decimals,
      blockchain,
      priceUsd: Number.isFinite(t.price) && t.price > 0 ? t.price : undefined,
      contractAddress: t.contractAddress,
      icon: getTokenIconSrc(t.assetId) ?? meta?.icon,
      transferAssetId,
    })
  }

  return out
}

export const depositRouter = {
  tokens: publicProcedure.query(async () => {
    return await listDepositTokens()
  }),

  quote: publicProcedure
    .input(
      z.object({
        originAssetId: z.string().min(1),
        destinationAssetId: z.string().min(1),
        amount: AmountSchema.optional(),
        slippageBps: z.number().int().min(0).max(2_000).default(50),
        intentsAccountId: z.string().min(1).optional(),
        depositType: DepositTypeSchema.default('ORIGIN_CHAIN'),
        fundingWalletAddress: z.string().min(1).optional(),
      }),
    )
    .mutation(async ({ input }) => {
      const tokens = await listDepositTokens()
      const originToken = tokens.find((t) => t.id === input.originAssetId)
      if (!originToken) {
        throw createDepositAssetUnsupportedError({
          field: 'originAssetId',
          userMessage: 'Selected origin asset is not supported for deposits.',
        })
      }
      if (!isAllowedDepositSymbol(originToken.symbol)) {
        throw createDepositAssetUnsupportedError({
          field: 'originAssetId',
          userMessage: 'Selected origin asset is not supported for deposits.',
        })
      }

      const destinationToken = tokens.find(
        (t) => t.id === input.destinationAssetId,
      )
      if (!destinationToken) {
        throw createDepositAssetUnsupportedError({
          field: 'destinationAssetId',
          userMessage:
            'Selected destination asset is not supported for deposits.',
        })
      }
      if (!isAllowedDepositSymbol(destinationToken.symbol)) {
        throw createDepositAssetUnsupportedError({
          field: 'destinationAssetId',
          userMessage:
            'Selected destination asset is not supported for deposits.',
        })
      }

      const amountBase = input.amount
        ? decimalToBaseUnits(input.amount, originToken.decimals)
        : 10n ** BigInt(originToken.decimals)
      if (amountBase <= 0n) {
        throw createAppError({
          domain: 'VALIDATION',
          reason: 'AMOUNT_NON_POSITIVE',
          debug: {
            fieldErrors: [
              createDepositFieldError({
                field: 'amount',
                reason: 'AMOUNT_NON_POSITIVE',
                message: 'Enter an amount greater than zero.',
              }),
            ],
          },
        })
      }

      ensureOneClickConfigured()

      const intentsAccountId = input.intentsAccountId
      if (!intentsAccountId) {
        throw createAppError({
          domain: 'WALLET',
          reason: 'NOT_CONNECTED',
          userMessage: 'Connect your wallet to request a live deposit quote.',
          debug: {
            fieldErrors: [
              createDepositFieldError({
                field: 'intentsAccountId',
                reason: 'FIELD_REQUIRED',
                message: 'Connect your wallet to request a live deposit quote.',
              }),
            ],
          },
        })
      }

      const refundType: 'INTENTS' | 'ORIGIN_CHAIN' =
        input.depositType === 'INTENTS'
          ? 'INTENTS'
          : input.fundingWalletAddress
            ? 'ORIGIN_CHAIN'
            : 'INTENTS'

      const refundTo =
        input.depositType === 'INTENTS'
          ? intentsAccountId
          : (input.fundingWalletAddress ?? intentsAccountId)

      if (
        input.depositType === 'ORIGIN_CHAIN' &&
        refundType === 'ORIGIN_CHAIN' &&
        EVM_DEPOSIT_CHAINS.has(originToken.blockchain) &&
        !isEvmAddress(refundTo)
      ) {
        throw createAppError({
          domain: 'WALLET',
          reason: 'CHAIN_ADDRESS_REQUIRED',
          userMessage:
            'Connect an EVM wallet for this deposit chain, then refresh the quote.',
          debug: {
            fieldErrors: [
              createDepositFieldError({
                field: 'fundingWalletAddress',
                reason: 'FIELD_REQUIRED',
                message:
                  'Connect an EVM wallet for this deposit chain, then refresh the quote.',
              }),
            ],
          },
        })
      }

      const deadline = getOneClickDeadlineIso()
      const appFees = getOneClickAppFees()
      const { referral } = getOneClickDefaults()

      const baseQuotePayload = {
        dry: false,
        depositMode: 'SIMPLE',
        swapType: input.amount ? 'EXACT_INPUT' : 'FLEX_INPUT',
        slippageTolerance: input.slippageBps,
        originAsset: input.originAssetId,
        depositType: input.depositType,
        destinationAsset: input.destinationAssetId,
        refundTo,
        refundType,
        recipient: intentsAccountId,
        recipientType: 'INTENTS',
        deadline,
        referral,
        ...(appFees ? { appFees } : {}),
        quoteWaitingTimeMs: 0,
      } as const

      const requestOneClickQuote = async (amount: bigint) => {
        return await oneClickQuote({
          ...baseQuotePayload,
          amount: amount.toString(),
        })
      }

      const requestQuote = async () => {
        if (input.amount) return await requestOneClickQuote(amountBase)

        const probeAmounts: Array<bigint> = [
          amountBase,
          amountBase * 10n,
          amountBase * 100n,
          amountBase * 1_000n,
        ]

        const attempted = new Set<string>()
        const attempt = async (candidate: bigint) => {
          if (candidate <= 0n) return null
          const key = candidate.toString()
          if (attempted.has(key)) return null
          attempted.add(key)
          return await requestOneClickQuote(candidate)
        }

        let lastError: unknown = null
        for (const candidate of probeAmounts) {
          try {
            const result = await attempt(candidate)
            if (result) return result
          } catch (err) {
            lastError = err
            if (!(err instanceof HTTPError) || err.status !== 400) throw err

            const amountFailure = getOneClickQuoteAmountFailure(err)
            if (
              !amountFailure ||
              amountFailure.kind !== 'MIN_BRIDGE_AMOUNT' ||
              amountFailure.minimumBase <= 0n
            ) {
              continue
            }

            try {
              const result = await attempt(amountFailure.minimumBase)
              if (result) return result
            } catch (retryErr) {
              lastError = retryErr
              if (!(retryErr instanceof HTTPError) || retryErr.status !== 400) {
                throw retryErr
              }
            }
          }
        }

        throw (
          lastError ??
          createAppError({
            domain: 'QUOTE',
            reason: 'REQUEST_FAILED',
          })
        )
      }

      let res
      try {
        res = await requestQuote()
      } catch (err) {
        const amountFailure = getOneClickQuoteAmountFailure(err)
        if (!amountFailure) {
          throw err
        }

        throw createAppError({
          domain: 'QUOTE',
          reason: 'ROUTE_AMOUNT_TOO_SMALL',
          internalDebug: {
            input: {
              originAssetId: input.originAssetId,
              destinationAssetId: input.destinationAssetId,
              amountFailure:
                amountFailure.kind === 'MIN_BRIDGE_AMOUNT'
                  ? {
                      kind: amountFailure.kind,
                      minimumBase: amountFailure.minimumBase.toString(),
                      minimumDisplayAmount: amountFailure.minimumDisplayAmount,
                    }
                  : {
                      kind: amountFailure.kind,
                    },
            },
          },
          cause: err,
        })
      }

      const depositAddress = res.quote.depositAddress
      if (!depositAddress) {
        throw createAppError({
          domain: 'QUOTE',
          reason: 'DEPOSIT_ADDRESS_MISSING_INTERNAL',
          internalDebug: {
            input: {
              originAssetId: input.originAssetId,
              destinationAssetId: input.destinationAssetId,
            },
          },
        })
      }
      const minAmountIn = res.quote.minAmountIn ?? res.quote.amountIn
      const minAmountInFormatted = res.quote.minAmountIn
        ? formatBaseUnits(BigInt(res.quote.minAmountIn), originToken.decimals)
        : res.quote.amountInFormatted
      const minAmountOut = res.quote.minAmountOut ?? res.quote.amountOut

      return {
        isLive: true,
        correlationId: res.correlationId,
        signature: res.signature,
        depositType: input.depositType,
        originAssetId: input.originAssetId,
        destinationAssetId: input.destinationAssetId,
        intentsAccountId,
        refundTo,
        refundType,
        depositAddress,
        depositMemo: res.quote.depositMemo,
        deadline,
        minAmountIn,
        minAmountInFormatted,
        amountIn: res.quote.amountIn,
        amountInFormatted: res.quote.amountInFormatted,
        amountOut: res.quote.amountOut,
        amountOutFormatted: res.quote.amountOutFormatted,
        minAmountOut,
        timeEstimateSec: res.quote.timeEstimate,
      }
    }),

  submitDepositTx: publicProcedure
    .input(
      z.object({
        txHash: z.string().min(1),
        depositAddress: z.string().min(1),
        nearSenderAccount: z.string().min(1),
        memo: z.string().min(1).optional(),
      }),
    )
    .mutation(async ({ input }) => {
      ensureOneClickConfigured()

      await oneClickSubmitDepositTx({
        txHash: input.txHash,
        depositAddress: input.depositAddress,
        nearSenderAccount: input.nearSenderAccount,
        memo: input.memo,
      })

      return { ok: true }
    }),

  status: publicProcedure
    .input(
      z.object({
        depositAddress: z.string().min(1),
        depositMemo: z.string().min(1).optional(),
      }),
    )
    .query(async ({ input }) => {
      ensureOneClickConfigured()

      const params: Record<string, string> = {
        depositAddress: input.depositAddress,
      }
      if (input.depositMemo) params.depositMemo = input.depositMemo

      const res = await oneClickStatus(params)
      return { status: res.status, updatedAt: res.updatedAt }
    }),
} satisfies TRPCRouterRecord
