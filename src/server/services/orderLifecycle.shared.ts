import { messageFactory } from '@defuse-protocol/internal-utils'
import { TRPCError } from '@trpc/server'

import type {
  InvestmentCloseRequirements,
  Order,
  QuotePreview,
} from '@/shared/domain/types'

import type { OneClickAppFee } from '@/server/utils/oneclick'
import type { FundingInput, UserChainType } from './orderLifecycle.types'
import type { oneClickQuote } from '@/server/integrations/oneclick'
import { HTTPError } from '@/server/lib/http'
import { getFundingTokenMeta } from '@/server/services/fundingTokens'
import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import {
  prepareMultiSwapLegs,
  prepareQuoteLegs,
} from '@/server/services/orders'
import { getTokenDisplayByAssetIds } from '@/server/services/tokenDisplay'
import {
  ONECLICK_NOT_CONFIGURED_MESSAGE,
  isOneClickConfigured,
} from '@/server/utils/oneclick'

type SingleQuotePlan = Awaited<ReturnType<typeof prepareQuoteLegs>>
type IntentsSignerId = Parameters<
  typeof messageFactory.makeInnerTransferMessage
>[0]['signerId']
type InnerSwapMessage = Parameters<
  typeof messageFactory.makeSwapMessage
>[0]['innerMessage']
type OneClickQuoteResult = Awaited<ReturnType<typeof oneClickQuote>>

export type OneClickDepositType = 'INTENTS' | 'ORIGIN_CHAIN'
export type OneClickRecipientType = 'INTENTS' | 'DESTINATION_CHAIN'
export type OneClickQuoteErrorKind =
  | 'TOO_SMALL_OR_UNROUTABLE'
  | 'NO_LIQUIDITY'
  | 'UPSTREAM_UNAVAILABLE'
  | 'UNKNOWN'

type OneClickQuoteErrorContext = 'INVEST_PREVIEW' | 'EXIT'

const INVEST_TOO_SMALL_OR_UNROUTABLE_MESSAGE =
  'Amount too small for one or more routes. Increase amount or reduce split complexity. Try a larger spend amount or fewer funding tokens.'
const EXIT_TOO_SMALL_OR_UNROUTABLE_MESSAGE =
  'Exit amount is too low to bridge on available routes.'
const INVEST_NO_LIQUIDITY_MESSAGE =
  'No liquidity is currently available for one or more routes. Try funding with NEAR USDC or NEAR USDT, or choose a different bucket.'
const EXIT_NO_LIQUIDITY_MESSAGE =
  'No liquidity is currently available for this exit route.'
const QUOTE_UPSTREAM_UNAVAILABLE_MESSAGE =
  'Quote service is temporarily unavailable. Try again.'

export type SwapPlanLeg = {
  fundingTokenId: string
  destinationAssetId: string
  amountBase: bigint
}

export type PreparedInvestSwapPlan = {
  bucket: SingleQuotePlan['bucket']
  fundingToken: SingleQuotePlan['fundingToken']
  legs: SingleQuotePlan['legs']
  swapPlan: Array<SwapPlanLeg>
}

export type ExitSellPlanLeg = {
  idx: number
  originAssetId: string
  weightBps: number
  token?: { symbol: string; icon?: string }
  amountBase: bigint
}

export function ensureOneClickConfigured(): void {
  if (!isOneClickConfigured()) {
    throw new TRPCError({
      code: 'PRECONDITION_FAILED',
      message: ONECLICK_NOT_CONFIGURED_MESSAGE,
    })
  }
}

export function dummyRefundToForChain(
  chain: string,
  nearFallbackAccount: string,
): string {
  if (chain === 'near') return nearFallbackAccount
  if (chain === 'sol') return '11111111111111111111111111111111'
  return '0x0000000000000000000000000000000000000000'
}

export function sanitizeHttpErrorMessage(message: string): string {
  const m = message.match(/^HTTP \d+ [^:]+ for [^:]+: (.*)$/)
  const details = (m?.[1] ?? message).trim()
  return details.replace(/\s*correlationId=[0-9a-f-]+\b/gi, '').trim()
}

export function isOneClickBridgeAmountTooLowError(
  err: unknown,
): err is HTTPError {
  if (!(err instanceof HTTPError)) return false
  if (err.status !== 400) return false
  return /amount is too low for bridge/i.test(err.message)
}

export function classifyOneClickQuoteError(
  err: unknown,
): OneClickQuoteErrorKind {
  if (err instanceof HTTPError) {
    const message = sanitizeHttpErrorMessage(err.message)

    if (
      err.status === 400 &&
      (/amount is too low for bridge/i.test(message) ||
        /failed to get quote/i.test(message))
    ) {
      return 'TOO_SMALL_OR_UNROUTABLE'
    }

    if (err.status === 400 && /no liquidity available/i.test(message)) {
      return 'NO_LIQUIDITY'
    }

    if (err.status >= 500 || err.status === 429) {
      return 'UPSTREAM_UNAVAILABLE'
    }

    return 'UNKNOWN'
  }

  if (err instanceof Error) {
    if (
      /fetch failed|network|timed out|timeout|socket hang up|econnreset|eai_again|enotfound/i.test(
        err.message,
      )
    ) {
      return 'UPSTREAM_UNAVAILABLE'
    }
  }

  return 'UNKNOWN'
}

export function isOneClickQuoteTooSmallOrUnroutableError(
  err: unknown,
): boolean {
  return classifyOneClickQuoteError(err) === 'TOO_SMALL_OR_UNROUTABLE'
}

export function buildOneClickQuoteErrorMessage(args: {
  err: unknown
  context: OneClickQuoteErrorContext
  liquiditySymbols?: Array<string>
}): string {
  const kind = classifyOneClickQuoteError(args.err)

  if (kind === 'TOO_SMALL_OR_UNROUTABLE') {
    return args.context === 'INVEST_PREVIEW'
      ? INVEST_TOO_SMALL_OR_UNROUTABLE_MESSAGE
      : EXIT_TOO_SMALL_OR_UNROUTABLE_MESSAGE
  }

  if (kind === 'NO_LIQUIDITY') {
    if (args.context === 'INVEST_PREVIEW') {
      const liquiditySymbols = Array.from(
        new Set(
          (args.liquiditySymbols ?? [])
            .map((symbol) => symbol.trim())
            .filter(Boolean),
        ),
      )
      if (liquiditySymbols.length > 0) {
        return `No liquidity is currently available for: ${liquiditySymbols.join(
          ', ',
        )}. Try funding with NEAR USDC or NEAR USDT, or choose a different bucket.`
      }
    }

    return args.context === 'INVEST_PREVIEW'
      ? INVEST_NO_LIQUIDITY_MESSAGE
      : EXIT_NO_LIQUIDITY_MESSAGE
  }

  if (kind === 'UPSTREAM_UNAVAILABLE') {
    return QUOTE_UPSTREAM_UNAVAILABLE_MESSAGE
  }

  if (args.err instanceof Error) {
    return sanitizeHttpErrorMessage(args.err.message)
  }

  return String(args.err)
}

export async function prepareInvestSwapPlan(args: {
  bucketId: string
  bucketVersion?: number
  componentsOverride?: Array<{ assetId: string; weightBps: number }>
  funding: FundingInput
  spendAmount: string
  slippageBps: number
}): Promise<PreparedInvestSwapPlan> {
  if (args.funding.mode === 'SINGLE') {
    const fundingTokenId = args.funding.fundingTokenId
    const plan = await prepareQuoteLegs(
      {
        bucketId: args.bucketId,
        bucketVersion: args.bucketVersion,
        componentsOverride: args.componentsOverride,
        fundingTokenId,
        spendAmount: args.spendAmount,
        slippageBps: args.slippageBps,
      },
      getFundingTokenMeta,
    )

    return {
      bucket: plan.bucket,
      fundingToken: plan.fundingToken,
      legs: plan.legs,
      swapPlan: plan.bucket.components.map((component, idx) => ({
        fundingTokenId,
        destinationAssetId: component.assetId,
        amountBase: plan.allocationsBase[idx] ?? 0n,
      })),
    }
  }

  const plan = await prepareMultiSwapLegs(
    {
      bucketId: args.bucketId,
      bucketVersion: args.bucketVersion,
      componentsOverride: args.componentsOverride,
      fundingAllocations: args.funding.allocations.map((a) => ({
        fundingTokenId: a.fundingTokenId,
        amountBase: BigInt(a.amountBase),
      })),
    },
    getFundingTokenMeta,
  )

  return {
    bucket: plan.bucket,
    fundingToken: plan.fundingToken,
    legs: plan.legs,
    swapPlan: plan.swapLegs.map((l) => ({
      fundingTokenId: l.fundingTokenId,
      destinationAssetId: l.destinationAssetId,
      amountBase: l.amountBase,
    })),
  }
}

export function buildSigningRequests(args: {
  swapLegs: Order['swapLegs']
  fallbackFundingTokenId: string
  intentsAccountId: IntentsSignerId
  deadlineIso: string
  userChainType: UserChainType
}) {
  const intents = args.swapLegs.map((leg) => {
    const tokenId = leg.fundingTokenId ?? args.fallbackFundingTokenId
    const transferIntent = messageFactory.makeInnerTransferMessage({
      tokenDeltas: [[tokenId, BigInt(leg.amountIn)]],
      signerId: args.intentsAccountId,
      deadlineTimestamp: Date.parse(args.deadlineIso),
      receiverId: leg.depositAddress,
    }).intents?.[0]
    if (!transferIntent || transferIntent.intent !== 'transfer') {
      throw new Error('Failed to build transfer intent')
    }
    return transferIntent
  })

  return buildSigningRequestsFromIntents({
    intents,
    intentsAccountId: args.intentsAccountId,
    deadlineIso: args.deadlineIso,
    userChainType: args.userChainType,
  })
}

export function buildSigningRequestsFromIntents(args: {
  intents: InnerSwapMessage['intents']
  intentsAccountId: IntentsSignerId
  deadlineIso: string
  userChainType: UserChainType
}) {
  const deadlineTimestamp = Date.parse(args.deadlineIso)
  const innerMessage: InnerSwapMessage = {
    deadline: new Date(deadlineTimestamp).toISOString(),
    intents: args.intents,
    signer_id: args.intentsAccountId,
  }
  const msg = messageFactory.makeSwapMessage({ innerMessage })

  switch (args.userChainType) {
    case 'evm':
      return [
        {
          legIndex: 0,
          messageType: 'ERC191' as const,
          message: msg.ERC191.message,
        },
      ]
    case 'solana':
      return [
        {
          legIndex: 0,
          messageType: 'SOLANA' as const,
          message: Buffer.from(msg.SOLANA.message).toString('base64'),
        },
      ]
    case 'near':
      return [
        {
          legIndex: 0,
          messageType: 'NEP413' as const,
          message: msg.NEP413.message,
          recipient: msg.NEP413.recipient,
          nonce: Buffer.from(msg.NEP413.nonce).toString('base64'),
        },
      ]
    case 'webauthn':
      return [
        {
          legIndex: 0,
          messageType: 'WEBAUTHN' as const,
          message: msg.WEBAUTHN.payload,
          challenge: Buffer.from(msg.WEBAUTHN.challenge).toString('base64'),
          payload: msg.WEBAUTHN.payload,
        },
      ]
  }
}

function requireOneClickDepositAddress(res: OneClickQuoteResult): string {
  const depositAddress = res.quote.depositAddress
  if (!depositAddress) {
    throw new TRPCError({
      code: 'INTERNAL_SERVER_ERROR',
      message: '1Click quote missing depositAddress (did you set dry=false?)',
    })
  }
  return depositAddress
}

export function buildPendingSwapLeg(args: {
  res: OneClickQuoteResult
  destinationAssetId: string
  fundingTokenId: string
}): Order['swapLegs'][number] {
  return {
    destinationAssetId: args.destinationAssetId,
    depositAddress: requireOneClickDepositAddress(args.res),
    depositMemo: args.res.quote.depositMemo,
    fundingTokenId: args.fundingTokenId,
    amountIn: args.res.quote.amountIn,
    amountInFormatted: args.res.quote.amountInFormatted,
    minAmountOut: args.res.quote.minAmountOut ?? args.res.quote.amountOut,
    quotedOutAmountFormatted: args.res.quote.amountOutFormatted,
    status: 'PENDING_DEPOSIT',
    correlationId: args.res.correlationId,
    signature: args.res.signature,
  }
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

  const missingIds = order.quote.legs
    .filter((leg) => !leg.token?.symbol)
    .map((leg) => leg.assetId)
  const tokenById = await getTokenDisplayByAssetIds(missingIds)
  if (tokenById.size === 0) return order

  return {
    ...order,
    quote: {
      ...order.quote,
      legs: order.quote.legs.map((leg) => {
        if (leg.token?.symbol) return leg
        const token = tokenById.get(leg.assetId)
        if (!token) return leg
        return {
          ...leg,
          token,
        }
      }),
    },
  }
}

export async function hydrateOrderDisplayMeta(order: Order): Promise<Order> {
  const withFunding = await withFundingTokenMeta(order)
  return await withQuoteLegTokenMeta(withFunding)
}

export function applyQuoteResponsesToLegs(
  legs: QuotePreview['legs'],
  quoteResponses: Array<OneClickQuoteResult>,
): void {
  for (const [idx, response] of quoteResponses.entries()) {
    const leg = legs.at(idx)
    if (!leg) continue
    leg.spendAmountUsd = response.quote.amountInUsd
    leg.estimatedOutAmount = response.quote.amountOut
    leg.estimatedOutAmountFormatted = response.quote.amountOutFormatted
    leg.estimatedOutAmountUsd = response.quote.amountOutUsd
    leg.minOutAmount = response.quote.minAmountOut
  }
}

export async function getFundingTokenTransferAssetId(
  fundingTokenId: string,
): Promise<string | undefined> {
  const oneClickTokens = await getOneClickTokenList()
  const tokenInfo = oneClickTokens.find((t) => t.assetId === fundingTokenId)
  if (!tokenInfo?.assetId.startsWith('1cs_v1:')) return undefined
  return tokenInfo.assetId
}

export function buildExactInputQuoteRequest(args: {
  dry: boolean
  slippageBps: number
  originAsset: string
  depositType: OneClickDepositType
  destinationAsset: string
  amount: string
  refundTo: string
  refundType: OneClickDepositType
  recipient: string
  recipientType?: OneClickRecipientType
  deadline: string
  referral: string
  appFees: Array<OneClickAppFee> | undefined
}): Parameters<typeof oneClickQuote>[0] {
  return {
    dry: args.dry,
    depositMode: 'SIMPLE',
    swapType: 'EXACT_INPUT',
    slippageTolerance: args.slippageBps,
    originAsset: args.originAsset,
    depositType: args.depositType,
    destinationAsset: args.destinationAsset,
    amount: args.amount,
    refundTo: args.refundTo,
    refundType: args.refundType,
    recipient: args.recipient,
    recipientType: args.recipientType ?? 'INTENTS',
    deadline: args.deadline,
    referral: args.referral,
    ...(args.appFees ? { appFees: args.appFees } : {}),
    quoteWaitingTimeMs: 0,
  }
}

export function buildExitSellPlan(order: Order): Array<ExitSellPlanLeg> {
  const grouped = new Map<string, ExitSellPlanLeg>()

  for (const [idx, leg] of order.quote.legs.entries()) {
    const rawAmountBase =
      order.swapLegs[idx]?.executedOutAmount ?? leg.estimatedOutAmount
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

    if (amountBase <= 0n) continue

    const existing = grouped.get(leg.assetId)
    if (existing) {
      existing.amountBase += amountBase
      if (!existing.token && leg.token) {
        existing.token = leg.token
      }
      continue
    }

    grouped.set(leg.assetId, {
      idx,
      originAssetId: leg.assetId,
      weightBps: leg.weightBps,
      token: leg.token,
      amountBase,
    })
  }

  return Array.from(grouped.values())
}

export function buildSerializedExitCloseRequirements(
  order: Order,
): InvestmentCloseRequirements {
  try {
    const sellPlan = buildExitSellPlan(order)
    if (sellPlan.length === 0) {
      return {
        requirements: [],
        unavailableReason:
          'Exit is not available for this investment (no non-zero legs).',
      }
    }

    return {
      requirements: sellPlan.map((leg) => ({
        assetId: leg.originAssetId,
        amountBase: leg.amountBase.toString(),
        ...(leg.token ? { token: leg.token } : {}),
      })),
      unavailableReason: null,
    }
  } catch (err) {
    if (err instanceof TRPCError && err.code === 'BAD_REQUEST') {
      return {
        requirements: [],
        unavailableReason: err.message,
      }
    }
    throw err
  }
}

export function ensureOneClickOrder(order: Order): void {
  const isOneClickOrder = order.swapLegs.some((l) => l.correlationId)
  if (!isOneClickOrder) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Order was not created via 1Click.',
    })
  }
}
