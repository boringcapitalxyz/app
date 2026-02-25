import { authIdentity } from '@defuse-protocol/internal-utils'
import { TRPCError } from '@trpc/server'

import {
  buildExactInputQuoteRequest,
  buildExitSellPlan,
  buildOneClickQuoteErrorMessage,
  buildPendingSwapLeg,
  buildSigningRequests,
  ensureOneClickConfigured,
  hydrateOrderDisplayMeta,
  isOneClickBridgeAmountTooLowError,
  isOneClickQuoteTooSmallOrUnroutableError,
} from './orderLifecycle.shared'
import {
  buildPreparedOrderDraft,
  healStalePendingOrderReservation,
  persistPreparedOrderDraft,
} from './orderLifecycle.prepared'
import type {
  AuthenticatedOrderUser,
  ExitPreviewResult,
  ExitPreviewSkippedLeg,
  PrepareExitInput,
  PreparedOrderDraft,
  PreviewExitInput,
} from './orderLifecycle.types'
import type { QuotePreview, Token } from '@/shared/domain/types'
import { getAppDb } from '@/server/db/appDb'
import { oneClickQuote } from '@/server/integrations/oneclick'
import { getFundingTokenMeta } from '@/server/services/fundingTokens'
import { getCanonicalBucketComponentAssetIdMap } from '@/server/services/componentAssetCanonicalization'
import { getInvestmentById, setPendingOrder } from '@/server/store/investments'
import { getMockOrder } from '@/server/store/orders'
import {
  getOneClickAppFees,
  getOneClickDeadlineIso,
  getOneClickDefaults,
  parseOneClickBridgeMinAmount,
} from '@/server/utils/oneclick'

async function loadExitPreparationContext(
  input: Pick<
    PrepareExitInput | PreviewExitInput,
    'investmentId' | 'exitToTokenId'
  >,
  intentsAccountId: string,
): Promise<{
  investment: NonNullable<Awaited<ReturnType<typeof getInvestmentById>>>
  openOrderId: string
  investmentOrder: NonNullable<Awaited<ReturnType<typeof getMockOrder>>>
  exitToken: Token
  intentsAccountId: string
}> {
  let investment = await getInvestmentById(input.investmentId)
  if (!investment) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Investment not found' })
  }

  if (investment.status !== 'RUNNING') {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Only RUNNING investments can be exited.',
    })
  }

  if (intentsAccountId !== investment.intentsAccountId) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Connected wallet does not match the investment owner.',
    })
  }

  if (investment.pendingOrderId) {
    await healStalePendingOrderReservation({
      investmentId: investment.id,
      pendingOrderId: investment.pendingOrderId,
    })
    investment = await getInvestmentById(input.investmentId)
    if (!investment) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Investment not found',
      })
    }

    if (investment.pendingOrderId) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Investment has an order in progress.',
      })
    }
  }

  const openOrderId = investment.openOrderId
  if (!openOrderId) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Investment is missing its open order.',
    })
  }

  const investmentOrder = await getMockOrder(openOrderId)
  if (!investmentOrder) {
    throw new TRPCError({
      code: 'NOT_FOUND',
      message: 'Open order not found for this investment.',
    })
  }

  const hydratedInvestmentOrder = await hydrateOrderDisplayMeta(investmentOrder)

  const exitToken = await getFundingTokenMeta(input.exitToTokenId)
  if (!exitToken) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Unsupported exit token (only USDC/USDT supported).',
    })
  }

  return {
    investment,
    openOrderId,
    investmentOrder: hydratedInvestmentOrder,
    exitToken,
    intentsAccountId,
  }
}

async function quoteExitOrderLegs(args: {
  investmentOrder: NonNullable<Awaited<ReturnType<typeof getMockOrder>>>
  exitToken: Token
  intentsAccountId: string
  slippageBps: number
  dry?: boolean
}): Promise<{
  quote: QuotePreview
  quoteResponses: Array<Awaited<ReturnType<typeof oneClickQuote>>>
  quoteRequestsForOrder: Array<Record<string, unknown>>
  filteredSellPlan: Array<ReturnType<typeof buildExitSellPlan>[number]>
  includedLegs: ExitPreviewResult['includedLegs']
  skippedLegs: Array<ExitPreviewSkippedLeg>
  skippedLegCount: number
  deadline: string
}> {
  const canonicalByAssetId = await getCanonicalBucketComponentAssetIdMap(
    args.investmentOrder.quote.legs.map((leg) => leg.assetId),
  )
  const canonicalizedInvestmentOrder = {
    ...args.investmentOrder,
    quote: {
      ...args.investmentOrder.quote,
      legs: args.investmentOrder.quote.legs.map((leg) => ({
        ...leg,
        assetId: canonicalByAssetId.get(leg.assetId) ?? leg.assetId,
      })),
    },
  }

  const sellPlan = buildExitSellPlan(canonicalizedInvestmentOrder)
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
  const refundTo = args.intentsAccountId

  const quoteRequests = sellPlan.map((leg) =>
    buildExactInputQuoteRequest({
      dry: args.dry ?? false,
      slippageBps: args.slippageBps,
      originAsset: leg.originAssetId,
      depositType,
      destinationAsset: args.exitToken.id,
      amount: leg.amountBase.toString(),
      refundTo,
      refundType,
      recipient: args.intentsAccountId,
      deadline,
      referral,
      appFees,
    }),
  )

  const quoteResults = await Promise.all(
    quoteRequests.map(async (request, idx) => {
      const planned = sellPlan.at(idx)
      if (!planned) {
        return {
          idx,
          ok: false as const,
          err: new Error('Missing sell plan leg'),
          planned: null,
        }
      }

      try {
        const res = await oneClickQuote(request)
        return { idx, ok: true as const, planned, res }
      } catch (err) {
        return { idx, ok: false as const, planned, err }
      }
    }),
  )

  const successfulQuotes = quoteResults.filter(
    (result): result is Extract<(typeof quoteResults)[number], { ok: true }> =>
      result.ok,
  )
  const failedQuotes = quoteResults.filter((result) => !result.ok)
  const skippedQuotes = failedQuotes.filter((result) =>
    isOneClickQuoteTooSmallOrUnroutableError(result.err),
  )
  const fatalQuotes = failedQuotes.filter(
    (result) => !isOneClickQuoteTooSmallOrUnroutableError(result.err),
  )

  if (fatalQuotes.length > 0) {
    const err = fatalQuotes[0]?.err
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: buildOneClickQuoteErrorMessage({
        err,
        context: 'EXIT',
      }),
    })
  }

  if (successfulQuotes.length === 0) {
    const bridgeMinErr = skippedQuotes.find((result) =>
      isOneClickBridgeAmountTooLowError(result.err),
    )
    const min =
      bridgeMinErr?.err instanceof Error
        ? parseOneClickBridgeMinAmount(bridgeMinErr.err.message)
        : null
    const suffix = min ? ` (minimum: ${min})` : ''
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: `${buildOneClickQuoteErrorMessage({
        err: skippedQuotes[0]?.err ?? new Error('Failed to get quote'),
        context: 'EXIT',
      })}${suffix}`,
    })
  }

  const filteredSellPlan = successfulQuotes.map((q) => q.planned)
  const quoteResponses = successfulQuotes.map((q) => q.res)
  const quoteRequestsForOrder = successfulQuotes.map(
    (q) => quoteRequests[q.idx] ?? {},
  )
  const skippedLegs = skippedQuotes.flatMap((result) => {
    if (!result.planned) return []
    return [
      {
        assetId: result.planned.originAssetId,
        symbol: result.planned.token?.symbol,
        icon: result.planned.token?.icon,
        amountBase: result.planned.amountBase.toString(),
        weightBps: result.planned.weightBps,
        reason: 'TOO_SMALL_OR_UNROUTABLE' as const,
      },
    ]
  })
  const skippedLegCount = skippedLegs.length

  const quote: QuotePreview = {
    bucketId: args.investmentOrder.bucketId,
    fundingTokenId: args.exitToken.id,
    fundingTokenTransferAssetId: undefined,
    fundingToken: {
      symbol: args.exitToken.symbol,
      icon: args.exitToken.icon,
    },
    kind: 'EXIT',
    spendAmount: 'ALL',
    slippageBps: args.slippageBps,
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
        ? ` Skipped ${skippedLegCount} small leg(s); remaining dust stays in Intents.`
        : ''
    }`,
  }

  return {
    quote,
    quoteResponses,
    quoteRequestsForOrder,
    filteredSellPlan,
    includedLegs: filteredSellPlan.map((leg) => ({
      assetId: leg.originAssetId,
      symbol: leg.token?.symbol,
      icon: leg.token?.icon,
      amountBase: leg.amountBase.toString(),
      weightBps: leg.weightBps,
    })),
    skippedLegs,
    skippedLegCount,
    deadline,
  }
}

export async function previewExitOrderForIntentsAccount(input: {
  investmentId: string
  exitToTokenId: string
  slippageBps: number
  intentsAccountId: string
  dry?: boolean
}): Promise<ExitPreviewResult> {
  ensureOneClickConfigured()

  const { investmentOrder, exitToken } = await loadExitPreparationContext(
    input,
    input.intentsAccountId,
  )

  const quoted = await quoteExitOrderLegs({
    investmentOrder,
    exitToken,
    intentsAccountId: input.intentsAccountId,
    slippageBps: input.slippageBps,
    dry: input.dry,
  })

  return {
    quotePreview: quoted.quote,
    includedLegs: quoted.includedLegs,
    skippedLegs: quoted.skippedLegs,
    skippedLegCount: quoted.skippedLegCount,
  }
}

export async function previewExitOrder(
  input: PreviewExitInput,
): Promise<ExitPreviewResult> {
  const intentsAccountId = authIdentity.authHandleToIntentsUserId(
    input.userAddress,
    input.userChainType,
  )

  return await previewExitOrderForIntentsAccount({
    investmentId: input.investmentId,
    exitToTokenId: input.exitToTokenId,
    slippageBps: input.slippageBps,
    intentsAccountId,
    dry: false,
  })
}

export async function prepareExitOrder(
  input: PrepareExitInput,
  user: AuthenticatedOrderUser,
): Promise<PreparedOrderDraft> {
  ensureOneClickConfigured()

  const intentsAccountId = user.intentsAccountId as ReturnType<
    typeof authIdentity.authHandleToIntentsUserId
  >
  const { investment, openOrderId, investmentOrder, exitToken } =
    await loadExitPreparationContext(input, intentsAccountId)

  const quoted = await quoteExitOrderLegs({
    investmentOrder,
    exitToken,
    intentsAccountId,
    slippageBps: input.slippageBps,
    dry: false,
  })

  const depositType = 'INTENTS' as const
  const swapLegs = quoted.quoteResponses.map((res, idx) => {
    const planned = quoted.filteredSellPlan.at(idx)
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
  })

  const signingRequests = buildSigningRequests({
    swapLegs,
    fallbackFundingTokenId: quoted.quote.fundingTokenId,
    intentsAccountId,
    deadlineIso: quoted.deadline,
    userChainType: user.userChainType,
  })

  const now = new Date()
  const { draft, payload } = buildPreparedOrderDraft({
    kind: 'EXIT',
    investmentId: investment.id,
    intentsAccountId,
    expectedInvestmentStatus: 'RUNNING',
    requiredOpenOrderId: openOrderId,
    quotePreview: quoted.quote,
    swapLegs,
    signingRequests,
    quoteRequests: quoted.quoteRequestsForOrder,
    quoteResponses: quoted.quoteResponses,
    now,
  })

  await persistPreparedOrderDraft({
    draftExecutionId: draft.draftExecutionId,
    expiresAt: draft.expiresAt,
    payload,
    now,
  })

  const reserved = await setPendingOrder({
    investmentId: investment.id,
    pendingOrderId: draft.draftExecutionId,
    expectedStatus: 'RUNNING',
    now,
  })

  if (!reserved) {
    await getAppDb()
      .deleteFrom('order_execution_drafts')
      .where('id', '=', draft.draftExecutionId)
      .execute()

    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Investment has an order in progress.',
    })
  }

  return draft
}

// Deprecated: retained temporarily for backward compatibility.
export const exitInvestmentOrder = prepareExitOrder
