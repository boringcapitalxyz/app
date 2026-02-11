import { authIdentity, messageFactory } from '@defuse-protocol/internal-utils'
import { TRPCError } from '@trpc/server'

import type { Order, OrderStatus, QuotePreview } from '@/shared/domain/types'

import {
  oneClickQuote,
  oneClickStatus,
  oneClickSubmitDepositTx,
} from '@/server/integrations/oneclick'
import { HTTPError } from '@/server/lib/http'
import { getFundingTokenMeta } from '@/server/services/fundingTokens'
import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import {
  aggregateOrderStatus,
  prepareMultiSwapLegs,
  prepareQuoteLegs,
} from '@/server/services/orders'
import { getTokenDisplayByAssetIds } from '@/server/services/tokenDisplay'
import { getMockOrder, upsertMockOrder } from '@/server/store/orders'
import {
  ONECLICK_NOT_CONFIGURED_MESSAGE,
  getOneClickAppFees,
  getOneClickDeadlineIso,
  getOneClickDefaults,
  isOneClickConfigured,
  normalizeOneClickChainSlug,
  parseOneClickBridgeMinAmount,
} from '@/server/utils/oneclick'

export type UserChainType = 'evm' | 'solana' | 'near' | 'webauthn'
export type FundingInput =
  | {
      mode: 'SINGLE'
      fundingTokenId: string
    }
  | {
      mode: 'MULTI'
      allocations: Array<{
        fundingTokenId: string
        amountBase: string
      }>
    }

export interface PreviewOrderInput {
  basketId: string
  funding: FundingInput
  spendAmount: string
  slippageBps: number
  intentsAccountId: string
  depositType: 'INTENTS' | 'ORIGIN_CHAIN'
}

export interface ConfirmOrderInput {
  basketId: string
  funding: FundingInput
  spendAmount: string
  slippageBps: number
  userAddress: string
  userChainType: UserChainType
}

export interface ExitInvestmentInput {
  orderId: string
  exitToTokenId: string
  slippageBps: number
  userAddress: string
  userChainType: UserChainType
}

export interface SubmitDepositTxInput {
  orderId: string
  txHash: string
}

export interface PollOrderStatusInput {
  orderId: string
}

type SingleQuotePlan = Awaited<ReturnType<typeof prepareQuoteLegs>>
type SwapPlanLeg = {
  fundingTokenId: string
  destinationAssetId: string
  amountBase: bigint
}
type PreparedInvestSwapPlan = {
  basket: SingleQuotePlan['basket']
  fundingToken: SingleQuotePlan['fundingToken']
  legs: SingleQuotePlan['legs']
  swapPlan: Array<SwapPlanLeg>
}
type IntentsSignerId = Parameters<
  typeof messageFactory.makeInnerTransferMessage
>[0]['signerId']
type OneClickQuoteResult = Awaited<ReturnType<typeof oneClickQuote>>

function ensureOneClickConfigured(): void {
  if (!isOneClickConfigured()) {
    throw new TRPCError({
      code: 'PRECONDITION_FAILED',
      message: ONECLICK_NOT_CONFIGURED_MESSAGE,
    })
  }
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

async function prepareInvestSwapPlan(args: {
  basketId: string
  funding: FundingInput
  spendAmount: string
  slippageBps: number
}): Promise<PreparedInvestSwapPlan> {
  if (args.funding.mode === 'SINGLE') {
    const fundingTokenId = args.funding.fundingTokenId
    const plan = await prepareQuoteLegs(
      {
        basketId: args.basketId,
        fundingTokenId,
        spendAmount: args.spendAmount,
        slippageBps: args.slippageBps,
      },
      getFundingTokenMeta,
    )

    return {
      basket: plan.basket,
      fundingToken: plan.fundingToken,
      legs: plan.legs,
      swapPlan: plan.basket.components.map((component, idx) => ({
        fundingTokenId,
        destinationAssetId: component.assetId,
        amountBase: plan.allocationsBase[idx] ?? 0n,
      })),
    }
  }

  const plan = await prepareMultiSwapLegs(
    {
      basketId: args.basketId,
      fundingAllocations: args.funding.allocations.map((a) => ({
        fundingTokenId: a.fundingTokenId,
        amountBase: BigInt(a.amountBase),
      })),
    },
    getFundingTokenMeta,
  )

  return {
    basket: plan.basket,
    fundingToken: plan.fundingToken,
    legs: plan.legs,
    swapPlan: plan.swapLegs.map((l) => ({
      fundingTokenId: l.fundingTokenId,
      destinationAssetId: l.destinationAssetId,
      amountBase: l.amountBase,
    })),
  }
}

function buildSigningRequests(args: {
  swapLegs: Order['swapLegs']
  fallbackFundingTokenId: string
  intentsAccountId: IntentsSignerId
  deadlineIso: string
  userChainType: UserChainType
}) {
  const deadlineTimestamp = Date.parse(args.deadlineIso)

  return args.swapLegs.map((leg, idx) => {
    const tokenId = leg.fundingTokenId ?? args.fallbackFundingTokenId
    const innerMessage = messageFactory.makeInnerTransferMessage({
      tokenDeltas: [[tokenId, BigInt(leg.amountIn)]],
      signerId: args.intentsAccountId,
      deadlineTimestamp,
      receiverId: leg.depositAddress,
    })
    const msg = messageFactory.makeSwapMessage({ innerMessage })

    switch (args.userChainType) {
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

function buildPendingSwapLeg(args: {
  res: OneClickQuoteResult
  destinationAssetId: string
  fundingTokenId: string
  depositType: 'INTENTS' | 'ORIGIN_CHAIN'
}) {
  return {
    destinationAssetId: args.destinationAssetId,
    depositAddress: requireOneClickDepositAddress(args.res),
    depositMemo: args.res.quote.depositMemo,
    depositType: args.depositType,
    fundingTokenId: args.fundingTokenId,
    amountIn: args.res.quote.amountIn,
    amountInFormatted: args.res.quote.amountInFormatted,
    minAmountOut: args.res.quote.minAmountOut,
    amountOutFormatted: args.res.quote.amountOutFormatted,
    status: 'PENDING_DEPOSIT' as const,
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

async function hydrateOrderDisplayMeta(order: Order): Promise<Order> {
  const withFunding = await withFundingTokenMeta(order)
  return await withQuoteLegTokenMeta(withFunding)
}

function applyQuoteResponsesToLegs(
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

async function getFundingTokenTransferAssetId(
  fundingTokenId: string,
): Promise<string | undefined> {
  const oneClickTokens = await getOneClickTokenList()
  const tokenInfo = oneClickTokens.find((t) => t.assetId === fundingTokenId)
  if (!tokenInfo?.assetId.startsWith('1cs_v1:')) return undefined
  return tokenInfo.assetId
}

export async function previewOrder(
  input: PreviewOrderInput,
): Promise<QuotePreview> {
  ensureOneClickConfigured()

  const {
    basket,
    fundingToken,
    legs,
    swapPlan: swapLegs,
  } = await prepareInvestSwapPlan({
    basketId: input.basketId,
    funding: input.funding,
    spendAmount: input.spendAmount,
    slippageBps: input.slippageBps,
  })

  const { referral } = getOneClickDefaults()
  const deadline = getOneClickDeadlineIso()
  const appFees = getOneClickAppFees()

  const oneClickTokens = await getOneClickTokenList()
  const tokenInfo = oneClickTokens.find((t) => t.assetId === fundingToken.id)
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

  const quoteResponses = await Promise.all(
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

  applyQuoteResponsesToLegs(legs, quoteResponses)

  return {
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
}

export async function confirmOrder(input: ConfirmOrderInput) {
  ensureOneClickConfigured()

  const { basket, fundingToken, legs, swapPlan } = await prepareInvestSwapPlan({
    basketId: input.basketId,
    funding: input.funding,
    spendAmount: input.spendAmount,
    slippageBps: input.slippageBps,
  })

  const quote: QuotePreview = {
    basketId: basket.id,
    fundingTokenId: fundingToken.id,
    fundingTokenTransferAssetId: await getFundingTokenTransferAssetId(
      fundingToken.id,
    ),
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

  const intentsAccountId = authIdentity.authHandleToIntentsUserId(
    input.userAddress,
    input.userChainType,
  )

  const { referral } = getOneClickDefaults()
  const deadline = getOneClickDeadlineIso()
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
    quoteRequests.map((request) => oneClickQuote(request)),
  )
  applyQuoteResponsesToLegs(quote.legs, quoteResponses)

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
      const planned = swapPlan.at(idx)
      if (!planned?.destinationAssetId || !planned.fundingTokenId) {
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Invalid bucket leg mapping',
        })
      }
      return buildPendingSwapLeg({
        res,
        destinationAssetId: planned.destinationAssetId,
        fundingTokenId: planned.fundingTokenId,
        depositType,
      })
    }),
  }

  const saved = await upsertMockOrder(order)
  const signingRequests = buildSigningRequests({
    swapLegs: saved.swapLegs,
    fallbackFundingTokenId: saved.quote.fundingTokenId,
    intentsAccountId,
    deadlineIso: deadline,
    userChainType: input.userChainType,
  })

  return { order: saved, signingRequests }
}

type ExitSellPlanLeg = {
  idx: number
  originAssetId: string
  weightBps: number
  token?: { symbol: string; icon?: string }
  amountBase: bigint
}

function buildExitSellPlan(order: Order): Array<ExitSellPlanLeg> {
  return order.quote.legs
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
    .filter(Boolean) as Array<ExitSellPlanLeg>
}

export async function exitInvestmentOrder(input: ExitInvestmentInput) {
  ensureOneClickConfigured()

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

  const sellPlan = buildExitSellPlan(investmentOrder)
  if (sellPlan.length === 0) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Exit is not available for this investment (no non-zero legs).',
    })
  }

  const { referral } = getOneClickDefaults()
  const deadline = getOneClickDeadlineIso()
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
    quoteRequests.map(async (request, idx) => {
      const planned = sellPlan.at(idx)
      if (!planned) {
        return {
          ok: false as const,
          err: new Error('Missing sell plan leg'),
          planned: null,
        }
      }

      try {
        const res = await oneClickQuote(request)
        return { ok: true as const, planned, res }
      } catch (err) {
        return { ok: false as const, planned, err }
      }
    }),
  )

  const successfulQuotes = quoteResults.filter(
    (result): result is Extract<(typeof quoteResults)[number], { ok: true }> =>
      result.ok,
  )
  const failedQuotes = quoteResults.filter((result) => !result.ok)
  const skippedQuotes = failedQuotes.filter((result) =>
    isOneClickBridgeAmountTooLowError(result.err),
  )
  const fatalQuotes = failedQuotes.filter(
    (result) => !isOneClickBridgeAmountTooLowError(result.err),
  )

  if (fatalQuotes.length > 0) {
    const err = fatalQuotes[0]?.err
    const msg =
      err instanceof Error ? sanitizeHttpErrorMessage(err.message) : String(err)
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
      const res = quoteResponses.at(idx)
      if (!res) {
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Missing quote response for exit leg',
        })
      }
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
      const planned = filteredSellPlan.at(idx)
      if (!planned) {
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Invalid exit leg mapping',
        })
      }
      return buildPendingSwapLeg({
        res,
        destinationAssetId: exitToken.id,
        depositType,
        fundingTokenId: planned.originAssetId,
      })
    }),
  }

  const saved = await upsertMockOrder(order)
  const signingRequests = buildSigningRequests({
    swapLegs: saved.swapLegs,
    fallbackFundingTokenId: saved.quote.fundingTokenId,
    intentsAccountId,
    deadlineIso: deadline,
    userChainType: input.userChainType,
  })

  return { order: saved, signingRequests }
}

function ensureOneClickOrder(order: Order): {
  depositType: 'INTENTS' | 'ORIGIN_CHAIN'
} {
  const isOneClickOrder = order.swapLegs.some((l) => l.correlationId)
  if (!isOneClickOrder) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Order was not created via 1Click.',
    })
  }

  return { depositType: order.swapLegs[0]?.depositType ?? 'INTENTS' }
}

export async function submitOrderDepositTx(
  input: SubmitDepositTxInput,
): Promise<Order> {
  const existing = await getMockOrder(input.orderId)
  if (!existing) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Order not found' })
  }

  ensureOneClickConfigured()
  const { depositType } = ensureOneClickOrder(existing)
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
}

export async function pollOrderStatus(
  input: PollOrderStatusInput,
): Promise<Order> {
  const existing = await getMockOrder(input.orderId)
  if (!existing) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Order not found' })
  }

  ensureOneClickConfigured()
  ensureOneClickOrder(existing)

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
}
