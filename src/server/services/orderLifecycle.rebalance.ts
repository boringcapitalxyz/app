import {
  buildExactInputQuoteRequest,
  buildOneClickQuoteAppError,
  buildOneClickQuoteErrorMessage,
  buildPendingSwapLeg,
  buildSigningRequests,
  ensureOneClickConfigured,
  isOneClickQuoteTooSmallOrUnroutableError,
} from './orderLifecycle.shared'
import {
  buildPreparedOrderDraft,
  deletePreparedOrderDraft,
  loadPreparedOrderDraftByInvestmentId,
  persistPreparedOrderDraft,
} from './orderLifecycle.prepared'
import type {
  AuthenticatedOrderUser,
  PrepareRebalanceInput,
  PreparedOrderDraft,
  RebalancePreviewLeg,
  RebalancePreviewResult,
  RebalancePreviewSkippedLeg,
} from './orderLifecycle.types'
import type { QuotePreview } from '@/shared/domain/types'
import type { RebalancePlanResult } from '@/server/services/rebalancePlan'
import { formatBaseUnits } from '@/shared/domain/units'
import { oneClickQuote } from '@/server/integrations/oneclick'
import { createAppError } from '@/server/lib/errors/appError'
import { logger } from '@/server/lib/logger'
import { buildPreparedOrderResumeConflictUserMessage } from '@/server/services/orderLifecycle.copy'
import {
  MIN_REBALANCE_DRIFT_USD,
  buildRebalancePlan,
} from '@/server/services/rebalancePlan'
import { getInvestmentById } from '@/server/store/investments'
import { getActiveOrderForInvestment } from '@/server/store/orders'
import {
  getOneClickAppFees,
  getOneClickDeadlineIso,
  getOneClickDefaults,
} from '@/server/utils/oneclick'

const ORDER_IN_PROGRESS_MESSAGE = 'Investment has an order in progress.'
const REBALANCE_RESUME_DRAFT_MESSAGE =
  'Prepared rebalance found. Confirm rebalance to resume the existing prepared draft.'
const REBALANCE_NOT_NEEDED_MESSAGE =
  'Investment is already aligned; no rebalance needed.'
const REBALANCE_UNROUTABLE_MESSAGE =
  'Unable to route a meaningful rebalance with current drift.'

type RebalancePreparedDraftResolution =
  | { kind: 'NONE' }
  | { kind: 'RESUME_DRAFT'; draft: PreparedOrderDraft }
  | { kind: 'BLOCK'; message: string }

type SuccessfulQuoteResult = {
  idx: number
  planned: RebalancePlanResult['proposedLegs'][number]
  res: Awaited<ReturnType<typeof oneClickQuote>>
}

function formatOptionalBaseUnits(
  amount: string | undefined,
  decimals: number,
): string | undefined {
  if (!amount) return undefined

  try {
    return formatBaseUnits(BigInt(amount), decimals)
  } catch {
    return undefined
  }
}

function createRebalanceOwnerMismatchError(args: {
  investmentId: string
  expectedIntentsAccountId: string
  actualIntentsAccountId: string
}) {
  return createAppError({
    domain: 'INVESTMENT',
    reason: 'OWNER_MISMATCH',
    userMessage: 'Connected wallet does not match the investment owner.',
    debug: {
      entityId: args.investmentId,
    },
    internalDebug: {
      entityId: args.investmentId,
      input: {
        expectedIntentsAccountId: args.expectedIntentsAccountId,
        actualIntentsAccountId: args.actualIntentsAccountId,
      },
    },
  })
}

function createRebalanceConflictError(args: {
  investmentId: string
  userMessage: string
  input?: Record<string, unknown>
}) {
  return createAppError({
    domain: 'ORDER',
    reason: 'ALREADY_IN_PROGRESS',
    userMessage: args.userMessage,
    debug: {
      entityId: args.investmentId,
    },
    internalDebug: {
      entityId: args.investmentId,
      input: args.input,
    },
  })
}

function createRebalanceStateError(args: {
  investmentId: string
  userMessage: string
  input?: Record<string, unknown>
}) {
  return createAppError({
    domain: 'INVESTMENT',
    reason: 'STATE_CHANGED',
    userMessage: args.userMessage,
    debug: {
      entityId: args.investmentId,
    },
    internalDebug: {
      entityId: args.investmentId,
      input: args.input,
    },
  })
}

function requireRebalanceInvestmentAccess(args: {
  investment: Awaited<ReturnType<typeof getInvestmentById>>
  investmentId: string
  intentsAccountId: string
}): NonNullable<Awaited<ReturnType<typeof getInvestmentById>>> {
  const { investment } = args

  if (!investment) {
    throw createAppError({
      domain: 'INVESTMENT',
      reason: 'NOT_FOUND',
      userMessage: 'Investment not found',
      debug: {
        entityId: args.investmentId,
      },
      internalDebug: {
        entityId: args.investmentId,
      },
    })
  }

  if (investment.status !== 'RUNNING') {
    throw createAppError({
      domain: 'INVESTMENT',
      reason: 'STATE_RUNNING_REQUIRED',
      userMessage: 'Only RUNNING investments can be rebalanced.',
      debug: {
        entityId: investment.id,
      },
      internalDebug: {
        entityId: investment.id,
        input: {
          currentStatus: investment.status,
        },
      },
    })
  }

  if (!investment.openOrderId) {
    throw createRebalanceStateError({
      investmentId: investment.id,
      userMessage: 'Investment is missing its open order.',
      input: {
        openOrderId: investment.openOrderId,
      },
    })
  }

  if (investment.intentsAccountId !== args.intentsAccountId) {
    throw createRebalanceOwnerMismatchError({
      investmentId: investment.id,
      expectedIntentsAccountId: investment.intentsAccountId,
      actualIntentsAccountId: args.intentsAccountId,
    })
  }

  return investment
}

function isMatchingPreparedRebalanceDraft(args: {
  draft: Awaited<ReturnType<typeof loadPreparedOrderDraftByInvestmentId>>
  investmentId: string
  intentsAccountId: string
  openOrderId: string
  slippageBps: number
}): args is {
  draft: NonNullable<
    Awaited<ReturnType<typeof loadPreparedOrderDraftByInvestmentId>>
  >
  investmentId: string
  intentsAccountId: string
  openOrderId: string
  slippageBps: number
} {
  if (!args.draft) return false

  const payload = args.draft.payload
  if (payload.kind !== 'REBALANCE') return false
  if (payload.expectedInvestmentStatus !== 'RUNNING') return false
  if (payload.investmentId !== args.investmentId) return false
  if (payload.intentsAccountId !== args.intentsAccountId) return false
  if (payload.requiredOpenOrderId !== args.openOrderId) return false
  if (payload.quotePreview.slippageBps !== args.slippageBps) return false
  return true
}

async function resolvePendingRebalanceReservation(args: {
  investmentId: string
  intentsAccountId: string
  openOrderId: string
  slippageBps: number
  allowMatchingDraftResume: boolean
}): Promise<RebalancePreparedDraftResolution> {
  const draft = await loadPreparedOrderDraftByInvestmentId({
    investmentId: args.investmentId,
  })
  if (!draft) {
    return { kind: 'NONE' }
  }
  if (draft.isExpired) {
    await deletePreparedOrderDraft({
      draftExecutionId: draft.draft.draftExecutionId,
    })
    return { kind: 'NONE' }
  }

  if (
    args.allowMatchingDraftResume &&
    isMatchingPreparedRebalanceDraft({
      draft,
      investmentId: args.investmentId,
      intentsAccountId: args.intentsAccountId,
      openOrderId: args.openOrderId,
      slippageBps: args.slippageBps,
    })
  ) {
    return { kind: 'RESUME_DRAFT', draft: draft.draft }
  }

  return {
    kind: 'BLOCK',
    message: buildPreparedOrderResumeConflictUserMessage({
      kind: 'REBALANCE',
    }),
  }
}

function buildPreviewFromPlan(args: {
  bucketId: string
  plan: RebalancePlanResult
  quotePreview: QuotePreview | null
  proposedLegs: Array<RebalancePreviewLeg>
  skippedLegs: Array<RebalancePreviewSkippedLeg>
  totalDriftAddressedUsd: number
  message?: string
}): RebalancePreviewResult {
  return {
    kind: 'REBALANCE',
    quotePreview: args.quotePreview,
    assets: args.plan.assets,
    proposedLegs: args.proposedLegs,
    skippedLegs: args.skippedLegs,
    skippedLegCount: args.skippedLegs.length,
    totalPortfolioValueUsd: args.plan.totalPortfolioValueUsd,
    totalDriftUsd: args.plan.totalDriftUsd,
    totalDriftAddressedUsd: args.totalDriftAddressedUsd,
    residualDriftUsd: Math.max(
      0,
      args.plan.totalDriftUsd - args.totalDriftAddressedUsd,
    ),
    ...(args.message ? { message: args.message } : {}),
  }
}

function parseOptionalUsdAmount(value: string | undefined): number {
  if (!value) return 0
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function buildPreviewFromPreparedDraft(args: {
  plan: RebalancePlanResult
  draft: PreparedOrderDraft
}): RebalancePreviewResult {
  const totalDriftAddressedUsd = args.draft.quotePreview.legs.reduce(
    (sum, leg) => sum + parseOptionalUsdAmount(leg.spendAmountUsd),
    0,
  )

  return buildPreviewFromPlan({
    bucketId: args.plan.bucketId,
    plan: args.plan,
    quotePreview: args.draft.quotePreview,
    proposedLegs: args.plan.proposedLegs,
    skippedLegs: args.plan.skippedLegs,
    totalDriftAddressedUsd:
      totalDriftAddressedUsd > 0
        ? totalDriftAddressedUsd
        : args.plan.totalDriftAddressedUsd,
    message: REBALANCE_RESUME_DRAFT_MESSAGE,
  })
}

function buildRepresentativeQuotePreview(args: {
  bucketId: string
  slippageBps: number
  successfulQuotes: Array<SuccessfulQuoteResult>
  skippedLegCount: number
}): QuotePreview {
  const representative = args.successfulQuotes[0]

  return {
    bucketId: args.bucketId,
    fundingTokenId: representative.planned.originAssetId,
    fundingTokenTransferAssetId: undefined,
    fundingToken: {
      symbol: representative.planned.originSymbol,
      ...(representative.planned.originIcon
        ? { icon: representative.planned.originIcon }
        : {}),
    },
    kind: 'REBALANCE',
    spendAmount: representative.res.quote.amountInFormatted,
    slippageBps: args.slippageBps,
    legs: args.successfulQuotes.map(({ planned, res }) => ({
      assetId: planned.destinationAssetId,
      originAssetId: planned.originAssetId,
      weightBps: planned.targetWeightBps,
      spendAmount: res.quote.amountInFormatted,
      spendAmountUsd: res.quote.amountInUsd,
      estimatedOutAmount: res.quote.amountOut,
      estimatedOutAmountFormatted: res.quote.amountOutFormatted,
      estimatedOutAmountUsd: res.quote.amountOutUsd,
      minOutAmount: res.quote.minAmountOut,
      minOutAmountFormatted: formatOptionalBaseUnits(
        res.quote.minAmountOut,
        planned.destinationDecimals,
      ),
      token: {
        symbol: planned.destinationSymbol,
        ...(planned.destinationIcon ? { icon: planned.destinationIcon } : {}),
      },
      originToken: {
        symbol: planned.originSymbol,
        ...(planned.originIcon ? { icon: planned.originIcon } : {}),
      },
    })),
    disclaimer: `Rebalance quote via 1Click. Representative funding token shown for compatibility only. USD values are display-only.${
      args.skippedLegCount > 0
        ? ` Skipped ${args.skippedLegCount} leg(s); residual drift remains.`
        : ''
    }`,
  }
}

async function quoteRebalancePlan(args: {
  bucketId: string
  plan: RebalancePlanResult
  intentsAccountId: string
  slippageBps: number
  dry: boolean
}): Promise<{
  quotePreview: QuotePreview | null
  quoteRequests: Array<Record<string, unknown>>
  quoteResponses: Array<Awaited<ReturnType<typeof oneClickQuote>>>
  successfulQuotes: Array<SuccessfulQuoteResult>
  skippedLegs: Array<RebalancePreviewSkippedLeg>
  deadline: string | null
}> {
  if (args.plan.proposedLegs.length === 0) {
    return {
      quotePreview: null,
      quoteRequests: [],
      quoteResponses: [],
      successfulQuotes: [],
      skippedLegs: args.plan.skippedLegs,
      deadline: null,
    }
  }

  const { referral } = getOneClickDefaults()
  const deadline = getOneClickDeadlineIso()
  const appFees = getOneClickAppFees()
  const quoteRequests = args.plan.proposedLegs.map((leg) =>
    buildExactInputQuoteRequest({
      dry: args.dry,
      slippageBps: args.slippageBps,
      originAsset: leg.originAssetId,
      depositType: 'INTENTS',
      destinationAsset: leg.destinationAssetId,
      amount: leg.amountInBase,
      refundTo: args.intentsAccountId,
      refundType: 'INTENTS',
      recipient: args.intentsAccountId,
      deadline,
      referral,
      appFees,
    }),
  )

  const results = await Promise.all(
    quoteRequests.map(async (request, idx) => {
      const planned = args.plan.proposedLegs.at(idx)
      if (!planned) {
        return {
          idx,
          ok: false as const,
          err: new Error('Missing planned rebalance leg'),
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

  const successfulQuotes = results.filter(
    (result): result is Extract<(typeof results)[number], { ok: true }> =>
      result.ok,
  )
  const failedQuotes = results.filter((result) => !result.ok)
  const skippedLegs = [...args.plan.skippedLegs]

  for (const failed of failedQuotes) {
    if (failed.planned) {
      const skipped = {
        originAssetId: failed.planned.originAssetId,
        originSymbol: failed.planned.originSymbol,
        destinationAssetId: failed.planned.destinationAssetId,
        destinationSymbol: failed.planned.destinationSymbol,
        amountInBase: failed.planned.amountInBase,
        plannedValueUsd: failed.planned.plannedValueUsd,
        reason: 'UNROUTABLE' as const,
        message: buildOneClickQuoteErrorMessage({
          err: failed.err,
          context: 'REBALANCE',
        }),
      }
      skippedLegs.push(skipped)
      logger.info({
        event: 'rebalance_leg_skipped',
        investmentId: args.plan.investmentId,
        ...skipped,
      })
    }
  }

  const fatalQuote = failedQuotes.find(
    (result) => !isOneClickQuoteTooSmallOrUnroutableError(result.err),
  )
  if (fatalQuote) {
    throw buildOneClickQuoteAppError({
      err: fatalQuote.err,
      context: 'REBALANCE',
      affectedRoutes: failedQuotes.flatMap((result) => {
        if (!result.planned) return []
        return [result.planned.originAssetId, result.planned.destinationAssetId]
      }),
      internalDebug: {
        investmentId: args.plan.investmentId,
        failedLegCount: failedQuotes.length,
        skippedLegCount: skippedLegs.length,
      },
    })
  }

  if (successfulQuotes.length === 0) {
    return {
      quotePreview: null,
      quoteRequests: [],
      quoteResponses: [],
      successfulQuotes: [],
      skippedLegs,
      deadline,
    }
  }

  return {
    quotePreview: buildRepresentativeQuotePreview({
      bucketId: args.bucketId,
      slippageBps: args.slippageBps,
      successfulQuotes,
      skippedLegCount: skippedLegs.length,
    }),
    quoteRequests: successfulQuotes.map(
      ({ idx }) => quoteRequests[idx] ?? ({} as Record<string, unknown>),
    ),
    quoteResponses: successfulQuotes.map(({ res }) => res),
    successfulQuotes,
    skippedLegs,
    deadline,
  }
}

async function loadRebalancePreparationContext(args: {
  investmentId: string
  slippageBps: number
  intentsAccountId: string
  allowMatchingDraftResume?: boolean
}): Promise<{
  investment: NonNullable<Awaited<ReturnType<typeof getInvestmentById>>>
  openOrderId: string
  plan: RebalancePlanResult
  resumablePreparedDraft: PreparedOrderDraft | null
}> {
  const investment = requireRebalanceInvestmentAccess({
    investment: await getInvestmentById(args.investmentId),
    investmentId: args.investmentId,
    intentsAccountId: args.intentsAccountId,
  })

  const activeOrder = await getActiveOrderForInvestment({
    investmentId: investment.id,
  })
  if (activeOrder) {
    throw createRebalanceConflictError({
      investmentId: investment.id,
      userMessage: ORDER_IN_PROGRESS_MESSAGE,
      input: {
        activeOrderId: activeOrder.id,
      },
    })
  }

  const openOrderId = investment.openOrderId
  if (!openOrderId) {
    throw createRebalanceStateError({
      investmentId: investment.id,
      userMessage: 'Investment is missing its open order.',
      input: {
        openOrderId,
      },
    })
  }

  let resumablePreparedDraft: PreparedOrderDraft | null = null
  const reservation = await resolvePendingRebalanceReservation({
    investmentId: investment.id,
    intentsAccountId: args.intentsAccountId,
    openOrderId,
    slippageBps: args.slippageBps,
    allowMatchingDraftResume: args.allowMatchingDraftResume ?? false,
  })
  if (reservation.kind === 'BLOCK') {
    throw createRebalanceConflictError({
      investmentId: investment.id,
      userMessage: reservation.message,
      input: {
        openOrderId,
        slippageBps: args.slippageBps,
      },
    })
  }
  if (reservation.kind === 'RESUME_DRAFT') {
    resumablePreparedDraft = reservation.draft
  }

  const plan = await buildRebalancePlan({ investment })
  logger.info({
    event: 'rebalance_plan_built',
    investmentId: investment.id,
    bucketId: investment.bucketId,
    totalPortfolioValueUsd: plan.totalPortfolioValueUsd,
    totalDriftUsd: plan.totalDriftUsd,
    totalDriftAddressedUsd: plan.totalDriftAddressedUsd,
    proposedLegCount: plan.proposedLegs.length,
    skippedLegCount: plan.skippedLegs.length,
  })

  return {
    investment,
    openOrderId,
    plan,
    resumablePreparedDraft,
  }
}

export async function previewRebalanceOrder(
  input: PrepareRebalanceInput,
  user: Pick<AuthenticatedOrderUser, 'intentsAccountId'>,
): Promise<RebalancePreviewResult> {
  ensureOneClickConfigured()

  const { investment, plan, resumablePreparedDraft } =
    await loadRebalancePreparationContext({
      investmentId: input.investmentId,
      slippageBps: input.slippageBps,
      intentsAccountId: user.intentsAccountId,
      allowMatchingDraftResume: true,
    })

  if (resumablePreparedDraft) {
    return buildPreviewFromPreparedDraft({
      plan,
      draft: resumablePreparedDraft,
    })
  }

  if (
    plan.totalDriftUsd < MIN_REBALANCE_DRIFT_USD ||
    plan.proposedLegs.length === 0
  ) {
    return buildPreviewFromPlan({
      bucketId: investment.bucketId,
      plan,
      quotePreview: null,
      proposedLegs: [],
      skippedLegs: plan.skippedLegs,
      totalDriftAddressedUsd: 0,
      message: REBALANCE_NOT_NEEDED_MESSAGE,
    })
  }

  const quoted = await quoteRebalancePlan({
    bucketId: investment.bucketId,
    plan,
    intentsAccountId: user.intentsAccountId,
    slippageBps: input.slippageBps,
    dry: true,
  })
  const totalDriftAddressedUsd = quoted.successfulQuotes.reduce(
    (sum, quote) => sum + quote.planned.plannedValueUsd,
    0,
  )

  if (
    quoted.successfulQuotes.length === 0 ||
    totalDriftAddressedUsd < MIN_REBALANCE_DRIFT_USD
  ) {
    return buildPreviewFromPlan({
      bucketId: investment.bucketId,
      plan,
      quotePreview: null,
      proposedLegs: [],
      skippedLegs: quoted.skippedLegs,
      totalDriftAddressedUsd,
      message: REBALANCE_UNROUTABLE_MESSAGE,
    })
  }

  return buildPreviewFromPlan({
    bucketId: investment.bucketId,
    plan,
    quotePreview: quoted.quotePreview,
    proposedLegs: quoted.successfulQuotes.map(({ planned }) => planned),
    skippedLegs: quoted.skippedLegs,
    totalDriftAddressedUsd,
  })
}

export async function prepareRebalanceOrder(
  input: PrepareRebalanceInput,
  user: AuthenticatedOrderUser,
): Promise<PreparedOrderDraft> {
  ensureOneClickConfigured()

  const { investment, openOrderId, plan, resumablePreparedDraft } =
    await loadRebalancePreparationContext({
      investmentId: input.investmentId,
      slippageBps: input.slippageBps,
      intentsAccountId: user.intentsAccountId,
      allowMatchingDraftResume: true,
    })

  if (resumablePreparedDraft) {
    return resumablePreparedDraft
  }

  if (
    plan.totalDriftUsd < MIN_REBALANCE_DRIFT_USD ||
    plan.proposedLegs.length === 0
  ) {
    throw createAppError({
      domain: 'ORDER',
      reason: 'REBALANCE_NOT_NEEDED',
      userMessage: REBALANCE_NOT_NEEDED_MESSAGE,
      debug: {
        entityId: investment.id,
      },
      internalDebug: {
        entityId: investment.id,
        input: {
          totalDriftUsd: plan.totalDriftUsd,
          proposedLegCount: plan.proposedLegs.length,
        },
      },
    })
  }

  const quoted = await quoteRebalancePlan({
    bucketId: investment.bucketId,
    plan,
    intentsAccountId: user.intentsAccountId,
    slippageBps: input.slippageBps,
    dry: false,
  })
  const totalDriftAddressedUsd = quoted.successfulQuotes.reduce(
    (sum, quote) => sum + quote.planned.plannedValueUsd,
    0,
  )
  if (
    quoted.successfulQuotes.length === 0 ||
    totalDriftAddressedUsd < MIN_REBALANCE_DRIFT_USD ||
    !quoted.quotePreview
  ) {
    throw createAppError({
      domain: 'ORDER',
      reason: 'REBALANCE_UNROUTABLE',
      userMessage: REBALANCE_UNROUTABLE_MESSAGE,
      debug: {
        entityId: investment.id,
      },
      internalDebug: {
        entityId: investment.id,
        input: {
          successfulQuoteCount: quoted.successfulQuotes.length,
          totalDriftUsd: plan.totalDriftUsd,
          totalDriftAddressedUsd,
          skippedLegCount: quoted.skippedLegs.length,
          hasQuotePreview: Boolean(quoted.quotePreview),
        },
      },
    })
  }

  const swapLegs = quoted.successfulQuotes.map(({ planned, res }) =>
    buildPendingSwapLeg({
      res,
      destinationAssetId: planned.destinationAssetId,
      fundingTokenId: planned.originAssetId,
    }),
  )
  const signingRequests = buildSigningRequests({
    swapLegs,
    fallbackFundingTokenId: quoted.quotePreview.fundingTokenId,
    intentsAccountId: user.intentsAccountId as Parameters<
      typeof buildSigningRequests
    >[0]['intentsAccountId'],
    deadlineIso: quoted.deadline ?? getOneClickDeadlineIso(),
    userChainType: user.userChainType,
  })

  const now = new Date()
  const { draft, payload } = buildPreparedOrderDraft({
    kind: 'REBALANCE',
    investmentId: investment.id,
    intentsAccountId: user.intentsAccountId,
    expectedInvestmentStatus: 'RUNNING',
    requiredOpenOrderId: openOrderId,
    quotePreview: quoted.quotePreview,
    swapLegs,
    signingRequests,
    quoteRequests: quoted.quoteRequests,
    quoteResponses: quoted.quoteResponses,
    now,
  })

  await persistPreparedOrderDraft({
    draftExecutionId: draft.draftExecutionId,
    expiresAt: draft.expiresAt,
    payload,
    now,
  })

  return draft
}
