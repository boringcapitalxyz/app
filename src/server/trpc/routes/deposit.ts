import { TRPCError } from '@trpc/server'
import { z } from 'zod'

import { publicProcedure } from '../init'
import type { TRPCRouterRecord } from '@trpc/server'

import {
  oneClickQuote,
  oneClickStatus,
  oneClickSubmitDepositTx,
} from '@/server/integrations/oneclick'
import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import { getIntentTokenMetadata } from '@/server/services/tokenMetadata'
import {
  getOneClickAppFees,
  getOneClickDefaults,
  isOneClickConfigured,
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

function parseMinBridgeAmountFromOneClickError(err: unknown): bigint | null {
  if (!(err instanceof HTTPError)) return null
  if (err.status !== 400) return null
  if (!err.bodyText) return null

  try {
    const parsed = JSON.parse(err.bodyText) as unknown
    if (!parsed || typeof parsed !== 'object') return null
    const message = (parsed as Record<string, unknown>).message

    const msgText = Array.isArray(message)
      ? message.filter((m): m is string => typeof m === 'string').join(', ')
      : typeof message === 'string'
        ? message
        : ''

    if (!msgText) return null

    const match =
      msgText.match(/try at least\s+(\d+)/i) ??
      msgText.match(/at least\s+(\d+)/i)
    if (!match?.[1]) return null
    return BigInt(match[1])
  } catch {
    return null
  }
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
  if (!isOneClickConfigured()) {
    throw new TRPCError({
      code: 'PRECONDITION_FAILED',
      message:
        '1Click is not configured (missing ONECLICK_BASE_URL). Set it in app/.env.',
    })
  }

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
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Unsupported origin asset',
        })
      }
      if (!isAllowedDepositSymbol(originToken.symbol)) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: `Unsupported origin asset (only ${Array.from(
            ALLOWED_DEPOSIT_SYMBOLS,
          ).join(', ')} supported)`,
        })
      }

      const destinationToken = tokens.find(
        (t) => t.id === input.destinationAssetId,
      )
      if (!destinationToken) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Unsupported destination asset',
        })
      }
      if (!isAllowedDepositSymbol(destinationToken.symbol)) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: `Unsupported destination asset (only ${Array.from(
            ALLOWED_DEPOSIT_SYMBOLS,
          ).join(', ')} supported)`,
        })
      }

      const amountBase = input.amount
        ? decimalToBaseUnits(input.amount, originToken.decimals)
        : 10n ** BigInt(originToken.decimals)
      if (amountBase <= 0n) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Amount must be > 0',
        })
      }

      if (!isOneClickConfigured()) {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message:
            '1Click is not configured (missing ONECLICK_BASE_URL). Set it in app/.env.',
        })
      }

      const intentsAccountId = input.intentsAccountId
      if (!intentsAccountId) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Connect your wallet to request a live deposit quote.',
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
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message:
            'Connect an EVM wallet (e.g. MetaMask) for this deposit chain, then refresh the quote.',
        })
      }

      const { referral, deadlineMs } = getOneClickDefaults()
      const deadline = new Date(Date.now() + deadlineMs).toISOString()
      const appFees = getOneClickAppFees()

      const baseQuotePayload = {
        dry: false,
        depositMode: 'SIMPLE',
        swapType: 'FLEX_INPUT',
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

            const minBridgeAmount = parseMinBridgeAmountFromOneClickError(err)
            if (!minBridgeAmount || minBridgeAmount <= 0n) continue

            try {
              const result = await attempt(minBridgeAmount)
              if (result) return result
            } catch (retryErr) {
              lastError = retryErr
              if (!(retryErr instanceof HTTPError) || retryErr.status !== 400) {
                throw retryErr
              }
            }
          }
        }

        throw lastError ?? new Error('Unable to fetch deposit quote')
      }

      const res = await requestQuote()

      const depositAddress = res.quote.depositAddress
      if (!depositAddress) {
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: '1Click quote missing depositAddress',
        })
      }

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
        minAmountIn: res.quote.minAmountIn,
        minAmountInFormatted: formatBaseUnits(
          BigInt(res.quote.minAmountIn),
          originToken.decimals,
        ),
        amountIn: res.quote.amountIn,
        amountInFormatted: res.quote.amountInFormatted,
        amountOut: res.quote.amountOut,
        amountOutFormatted: res.quote.amountOutFormatted,
        minAmountOut: res.quote.minAmountOut,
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
      if (!isOneClickConfigured()) {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message:
            '1Click is not configured (missing ONECLICK_BASE_URL). Set it in app/.env.',
        })
      }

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
      if (!isOneClickConfigured()) {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message:
            '1Click is not configured (missing ONECLICK_BASE_URL). Set it in app/.env.',
        })
      }

      const params: Record<string, string> = {
        depositAddress: input.depositAddress,
      }
      if (input.depositMemo) params.depositMemo = input.depositMemo

      const res = await oneClickStatus(params)
      return { status: res.status, updatedAt: res.updatedAt }
    }),
} satisfies TRPCRouterRecord
