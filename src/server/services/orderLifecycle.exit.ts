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
  loadPreparedOrderDraftByExecutionId,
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

const ORDER_IN_PROGRESS_MESSAGE = 'Investment has an order in progress.'
const CLOSE_ORDER_CONFLICT_MESSAGE =
  'A different close order is already in progress. Retry with the same close settings to resume it.'

type ExitPendingReservationResolution =
  | { kind: 'CLEAR_AND_CONTINUE' }
  | { kind: 'RESUME_DRAFT'; draft: PreparedOrderDraft }
  | { kind: 'BLOCK'; message: string }

function isMatchingPreparedExitDraft(args: {
  draft: Awaited<ReturnType<typeof loadPreparedOrderDraftByExecutionId>>
  investmentId: string
  intentsAccountId: string
  openOrderId: string
  exitToTokenId: string
  slippageBps: number
}): args is {
  draft: NonNullable<
    Awaited<ReturnType<typeof loadPreparedOrderDraftByExecutionId>>
  >
  investmentId: string
  intentsAccountId: string
  openOrderId: string
  exitToTokenId: string
  slippageBps: number
} {
  if (!args.draft) return false

  const payload = args.draft.payload
  if (payload.kind !== 'EXIT') return false
  if (payload.expectedInvestmentStatus !== 'RUNNING') return false
  if (payload.investmentId !== args.investmentId) return false
  if (payload.intentsAccountId !== args.intentsAccountId) return false
  if (payload.requiredOpenOrderId !== args.openOrderId) return false
  if (payload.quotePreview.fundingTokenId !== args.exitToTokenId) return false
  if (payload.quotePreview.slippageBps !== args.slippageBps) return false
  return true
}

async function resolvePendingExitReservation(args: {
  investmentId: string
  pendingOrderId: string
  intentsAccountId: string
  openOrderId: string
  exitToTokenId: string
  slippageBps: number
  allowMatchingDraftResume: boolean
}): Promise<ExitPendingReservationResolution> {
  const db = getAppDb()

  const existingOrder = await db
    .selectFrom('bucket_orders')
    .select(['id'])
    .where('id', '=', args.pendingOrderId)
    .executeTakeFirst()
  if (existingOrder) {
    return { kind: 'BLOCK', message: ORDER_IN_PROGRESS_MESSAGE }
  }

  let draft: Awaited<ReturnType<typeof loadPreparedOrderDraftByExecutionId>>
  try {
    draft = await loadPreparedOrderDraftByExecutionId({
      draftExecutionId: args.pendingOrderId,
    })
  } catch {
    // Keep lock safety for malformed-but-live draft rows.
    return { kind: 'BLOCK', message: ORDER_IN_PROGRESS_MESSAGE }
  }
  if (!draft || draft.isExpired) {
    await healStalePendingOrderReservation({
      investmentId: args.investmentId,
      pendingOrderId: args.pendingOrderId,
    })
    return { kind: 'CLEAR_AND_CONTINUE' }
  }

  if (
    args.allowMatchingDraftResume &&
    isMatchingPreparedExitDraft({
      draft,
      investmentId: args.investmentId,
      intentsAccountId: args.intentsAccountId,
      openOrderId: args.openOrderId,
      exitToTokenId: args.exitToTokenId,
      slippageBps: args.slippageBps,
    })
  ) {
    return { kind: 'RESUME_DRAFT', draft: draft.draft }
  }

  return { kind: 'BLOCK', message: CLOSE_ORDER_CONFLICT_MESSAGE }
}

function requireExitInvestmentAccess(
  investment: Awaited<ReturnType<typeof getInvestmentById>>,
  intentsAccountId: string,
): NonNullable<Awaited<ReturnType<typeof getInvestmentById>>> {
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

  return investment
}

async function loadExitPreparationContext(
  input: Pick<
    PrepareExitInput | PreviewExitInput,
    'investmentId' | 'exitToTokenId' | 'slippageBps'
  >,
  intentsAccountId: string,
  options?: {
    allowMatchingDraftResume?: boolean
  },
): Promise<{
  investment: NonNullable<Awaited<ReturnType<typeof getInvestmentById>>>
  openOrderId: string
  investmentOrder: NonNullable<Awaited<ReturnType<typeof getMockOrder>>>
  exitToken: Token
  intentsAccountId: string
  resumablePreparedDraft: PreparedOrderDraft | null
}> {
  let investment = requireExitInvestmentAccess(
    await getInvestmentById(input.investmentId),
    intentsAccountId,
  )

  let openOrderId = investment.openOrderId
  if (!openOrderId) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Investment is missing its open order.',
    })
  }

  let resumablePreparedDraft: PreparedOrderDraft | null = null

  if (investment.pendingOrderId) {
    const resolution = await resolvePendingExitReservation({
      investmentId: investment.id,
      pendingOrderId: investment.pendingOrderId,
      intentsAccountId,
      openOrderId,
      exitToTokenId: input.exitToTokenId,
      slippageBps: input.slippageBps,
      allowMatchingDraftResume: options?.allowMatchingDraftResume ?? false,
    })

    if (resolution.kind === 'BLOCK') {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: resolution.message,
      })
    }

    if (resolution.kind === 'RESUME_DRAFT') {
      resumablePreparedDraft = resolution.draft
    } else {
      investment = requireExitInvestmentAccess(
        await getInvestmentById(input.investmentId),
        intentsAccountId,
      )

      openOrderId = investment.openOrderId
      if (!openOrderId) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Investment is missing its open order.',
        })
      }

      if (investment.pendingOrderId) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: ORDER_IN_PROGRESS_MESSAGE,
        })
      }
    }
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
    resumablePreparedDraft,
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
    disclaimer: `Exit quote via 1Click. USD values are display-only.${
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
  const {
    investment,
    openOrderId,
    investmentOrder,
    exitToken,
    resumablePreparedDraft,
  } = await loadExitPreparationContext(input, intentsAccountId, {
    allowMatchingDraftResume: true,
  })

  if (resumablePreparedDraft) {
    return resumablePreparedDraft
  }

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
      message: ORDER_IN_PROGRESS_MESSAGE,
    })
  }

  return draft
}

// Deprecated: retained temporarily for backward compatibility.
export const exitInvestmentOrder = prepareExitOrder
