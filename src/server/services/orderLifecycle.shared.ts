import { messageFactory } from '@defuse-protocol/internal-utils'

import type {
  InvestmentCloseRequirements,
  Order,
  QuotePreview,
  TokenDisplay,
} from '@/shared/domain/types'

import type { OneClickAppFee } from '@/server/utils/oneclick'
import type { FundingInput, UserChainType } from './orderLifecycle.types'
import type { oneClickQuote } from '@/server/integrations/oneclick'
import type { OneClickQuoteErrorKind as OneClickQuoteIntegrationErrorKind } from '@/server/integrations/oneclickErrors'
import type { V2TokenRegistryRow } from '@/server/services/tokenRegistry'
import { formatBaseUnits } from '@/shared/domain/units'
import {
  classifyOneClickQuoteError as classifyOneClickQuoteIntegrationError,
  isOneClickBridgeAmountTooLowError as isOneClickBridgeAmountTooLowIntegrationError,
} from '@/server/integrations/oneclickErrors'
import { createAppError, isAppError } from '@/server/lib/errors/appError'
import { HTTPError } from '@/server/lib/http'
import { getFundingTokenMeta } from '@/server/services/fundingTokens'
import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import {
  prepareMultiSwapLegs,
  prepareQuoteLegs,
} from '@/server/services/orders'
import { getTokenDisplayByAssetIds } from '@/server/services/tokenDisplay'
import { getV2TokenRegistryByIds } from '@/server/services/tokenRegistry'
import { isOneClickConfigured } from '@/server/utils/oneclick'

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
export type OneClickQuoteErrorKind = OneClickQuoteIntegrationErrorKind

type OneClickQuoteErrorContext = 'INVEST_PREVIEW' | 'EXIT' | 'REBALANCE'

const INVEST_TOO_SMALL_OR_UNROUTABLE_MESSAGE =
  'Amount too small for one or more routes. Increase amount or reduce split complexity. Try a larger spend amount or fewer funding tokens.'
const EXIT_TOO_SMALL_OR_UNROUTABLE_MESSAGE =
  'Exit amount is too low to bridge on available routes.'
const REBALANCE_TOO_SMALL_OR_UNROUTABLE_MESSAGE =
  'Rebalance drift is too small or unroutable on available routes.'
const INVEST_NO_LIQUIDITY_MESSAGE =
  'No liquidity is currently available for one or more routes. Try funding with NEAR USDC or NEAR USDT, or choose a different bucket.'
const EXIT_NO_LIQUIDITY_MESSAGE =
  'No liquidity is currently available for this exit route.'
const REBALANCE_NO_LIQUIDITY_MESSAGE =
  'No liquidity is currently available for one or more rebalance routes.'
const QUOTE_UPSTREAM_UNAVAILABLE_MESSAGE =
  'Quote service is temporarily unavailable. Try again.'
const QUOTE_REQUEST_FAILED_MESSAGE = 'Quote request failed. Try again.'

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
    throw createAppError({
      domain: 'CONFIG',
      reason: 'ONECLICK_NOT_CONFIGURED',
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

export function isOneClickBridgeAmountTooLowError(
  err: unknown,
): err is HTTPError {
  return isOneClickBridgeAmountTooLowIntegrationError(err)
}

export function classifyOneClickQuoteError(
  err: unknown,
): OneClickQuoteErrorKind {
  return classifyOneClickQuoteIntegrationError(err).kind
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
  const classification = classifyOneClickQuoteIntegrationError(args.err)

  if (classification.kind === 'TOO_SMALL_OR_UNROUTABLE') {
    if (args.context === 'INVEST_PREVIEW') {
      return INVEST_TOO_SMALL_OR_UNROUTABLE_MESSAGE
    }
    if (args.context === 'REBALANCE') {
      return REBALANCE_TOO_SMALL_OR_UNROUTABLE_MESSAGE
    }
    return EXIT_TOO_SMALL_OR_UNROUTABLE_MESSAGE
  }

  if (classification.kind === 'NO_LIQUIDITY') {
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

    if (args.context === 'INVEST_PREVIEW') {
      return INVEST_NO_LIQUIDITY_MESSAGE
    }
    if (args.context === 'REBALANCE') {
      return REBALANCE_NO_LIQUIDITY_MESSAGE
    }
    return EXIT_NO_LIQUIDITY_MESSAGE
  }

  if (classification.kind === 'UPSTREAM_UNAVAILABLE') {
    return QUOTE_UPSTREAM_UNAVAILABLE_MESSAGE
  }

  return QUOTE_REQUEST_FAILED_MESSAGE
}

function dedupeStrings(values?: Array<string>): Array<string> | undefined {
  if (!values) return undefined

  const deduped = Array.from(
    new Set(values.map((value) => value.trim()).filter(Boolean)),
  )

  return deduped.length > 0 ? deduped : undefined
}

function serializeOneClickAmountFailure(
  amountFailure:
    | ReturnType<typeof classifyOneClickQuoteIntegrationError>['amountFailure']
    | undefined,
):
  | {
      kind: 'MIN_BRIDGE_AMOUNT'
      minimumBase: string
      minimumDisplayAmount: string
    }
  | {
      kind: 'ROUTE_AMOUNT_TOO_SMALL'
    }
  | undefined {
  if (!amountFailure) return undefined

  if (amountFailure.kind === 'MIN_BRIDGE_AMOUNT') {
    return {
      kind: amountFailure.kind,
      minimumBase: amountFailure.minimumBase.toString(),
      minimumDisplayAmount: amountFailure.minimumDisplayAmount,
    }
  }

  return { kind: amountFailure.kind }
}

export function buildOneClickQuoteAppError(args: {
  err: unknown
  context: OneClickQuoteErrorContext
  liquiditySymbols?: Array<string>
  affectedRoutes?: Array<string>
  userMessage?: string
  internalDebug?: Record<string, unknown>
}) {
  const classification = classifyOneClickQuoteIntegrationError(args.err)
  const liquiditySymbols =
    args.context === 'INVEST_PREVIEW'
      ? dedupeStrings(args.liquiditySymbols)
      : undefined
  const affectedRoutes = dedupeStrings(args.affectedRoutes)
  const reason =
    classification.upstreamStatus === 429
      ? 'RATE_LIMITED'
      : classification.kind === 'TOO_SMALL_OR_UNROUTABLE'
        ? 'ROUTE_AMOUNT_TOO_SMALL'
        : classification.kind === 'NO_LIQUIDITY'
          ? 'NO_LIQUIDITY'
          : classification.kind === 'UPSTREAM_UNAVAILABLE'
            ? 'UPSTREAM_UNAVAILABLE'
            : 'REQUEST_FAILED'

  return createAppError({
    domain: 'QUOTE',
    reason,
    userMessage:
      args.userMessage ??
      buildOneClickQuoteErrorMessage({
        err: args.err,
        context: args.context,
        liquiditySymbols,
      }),
    debug: {
      liquiditySymbols,
      affectedRoutes,
    },
    internalDebug: {
      input: {
        ...(args.internalDebug ?? {}),
        quoteContext: args.context,
        liquiditySymbols,
        affectedRoutes,
        amountFailure: serializeOneClickAmountFailure(
          classification.amountFailure,
        ),
      },
      causeName: args.err instanceof Error ? args.err.name : undefined,
      causeMessage:
        args.err instanceof Error
          ? args.err.message
          : typeof args.err === 'string'
            ? args.err
            : undefined,
      stack: args.err instanceof Error ? args.err.stack : undefined,
      upstream:
        args.err instanceof HTTPError
          ? {
              service: args.err.service,
              status: args.err.status,
              correlationId: args.err.correlationId,
              url: args.err.url,
              retryable: args.err.retryable,
            }
          : undefined,
    },
    cause: args.err,
  })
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
    throw createAppError({
      domain: 'QUOTE',
      reason: 'DEPOSIT_ADDRESS_MISSING_INTERNAL',
      internalDebug: {
        input: {
          correlationId: res.correlationId,
          signature: res.signature,
        },
      },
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
  const needsTokenMeta = order.quote.legs.some((leg) => !leg.token?.symbol)
  const needsMinOutFormatting = order.quote.legs.some(
    (leg) => leg.minOutAmount && !leg.minOutAmountFormatted,
  )
  if (!needsTokenMeta && !needsMinOutFormatting) return order

  const missingIds = needsTokenMeta
    ? order.quote.legs
        .filter((leg) => !leg.token?.symbol)
        .map((leg) => leg.assetId)
    : []
  const minOutAssetIds = needsMinOutFormatting
    ? order.quote.legs
        .filter((leg) => leg.minOutAmount && !leg.minOutAmountFormatted)
        .map((leg) =>
          order.quote.kind === 'EXIT'
            ? order.quote.fundingTokenId
            : leg.assetId,
        )
    : []

  const [tokenById, registryById] = await Promise.all([
    missingIds.length > 0
      ? getTokenDisplayByAssetIds(missingIds)
      : Promise.resolve(new Map<string, TokenDisplay>()),
    minOutAssetIds.length > 0
      ? getV2TokenRegistryByIds(minOutAssetIds)
      : Promise.resolve(new Map<string, V2TokenRegistryRow>()),
  ])

  return {
    ...order,
    quote: {
      ...order.quote,
      legs: order.quote.legs.map((leg) => {
        let nextLeg = leg

        if (!leg.token?.symbol) {
          const token = tokenById.get(leg.assetId)
          if (token) {
            nextLeg = {
              ...nextLeg,
              token,
            }
          }
        }

        if (leg.minOutAmount && !leg.minOutAmountFormatted) {
          const minOutAssetId =
            order.quote.kind === 'EXIT'
              ? order.quote.fundingTokenId
              : leg.assetId
          const decimals = registryById.get(minOutAssetId)?.decimals
          if (typeof decimals === 'number') {
            try {
              nextLeg = {
                ...nextLeg,
                minOutAmountFormatted: formatBaseUnits(
                  BigInt(leg.minOutAmount),
                  decimals,
                ),
              }
            } catch {
              // Leave raw minOutAmount as the fallback display value.
            }
          }
        }

        return nextLeg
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
      throw createAppError({
        domain: 'INVESTMENT',
        reason: 'STATE_NOT_CLOSABLE',
        userMessage:
          'Exit is not available for this investment (missing executed token amounts).',
        internalDebug: {
          input: {
            legIndex: idx,
            assetId: leg.assetId,
          },
        },
      })
    }

    let amountBase: bigint
    try {
      amountBase = BigInt(rawAmountBase)
    } catch {
      throw createAppError({
        domain: 'INVESTMENT',
        reason: 'STATE_NOT_CLOSABLE',
        userMessage:
          'Exit is not available for this investment (invalid token amount).',
        internalDebug: {
          input: {
            legIndex: idx,
            assetId: leg.assetId,
            rawAmountBase,
          },
        },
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
    if (
      isAppError(err) &&
      err.appError.machine.domain === 'INVESTMENT' &&
      err.appError.machine.reason === 'STATE_NOT_CLOSABLE'
    ) {
      return {
        requirements: [],
        unavailableReason: err.appError.user.message,
      }
    }
    throw err
  }
}

export function ensureOneClickOrder(order: Order): void {
  const isOneClickOrder = order.swapLegs.some((l) => l.correlationId)
  if (!isOneClickOrder) {
    throw createAppError({
      domain: 'ORDER',
      reason: 'ONECLICK_REQUIRED',
      internalDebug: {
        entityId: order.id,
      },
    })
  }
}
