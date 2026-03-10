import { authIdentity } from '@defuse-protocol/internal-utils'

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
  ExitPreviewResult,
  ExitPreviewSkippedLeg,
  PrepareExitInput,
  PreparedOrderDraft,
  PreviewExitInput,
} from './orderLifecycle.types'
import type { InvestmentCloseRequirements, Token } from '@/shared/domain/types'
import type {
  InvestmentHolding,
  InvestmentHoldingsSnapshot,
} from '@/server/services/investmentHoldings'
import { formatBaseUnits } from '@/shared/domain/units'
import { oneClickQuote } from '@/server/integrations/oneclick'
import { getOneClickQuoteAmountFailure } from '@/server/integrations/oneclickErrors'
import {
  createAppError,
  createFieldError,
  createValidationAppError,
} from '@/server/lib/errors/appError'
import { getFundingTokenMeta } from '@/server/services/fundingTokens'
import { getInvestmentHoldings } from '@/server/services/investmentHoldings'
import { buildPreparedOrderResumeConflictUserMessage } from '@/server/services/orderLifecycle.copy'
import { getInvestmentById } from '@/server/store/investments'
import { getActiveOrderForInvestment } from '@/server/store/orders'
import {
  getOneClickAppFees,
  getOneClickDeadlineIso,
  getOneClickDefaults,
} from '@/server/utils/oneclick'

const ORDER_IN_PROGRESS_MESSAGE = 'Investment has an order in progress.'

type ExitPreparedDraftResolution =
  | { kind: 'NONE' }
  | { kind: 'RESUME_DRAFT'; draft: PreparedOrderDraft }
  | { kind: 'BLOCK'; message: string }

function createExitOwnerMismatchError(args: {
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

function createExitConflictError(args: {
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

function createExitStateError(args: {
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

type ExitSellPlanLeg = {
  idx: number
  originAssetId: string
  weightBps: number
  token?: { symbol: string; icon?: string }
  amountBase: bigint
}

function isMatchingPreparedExitDraft(args: {
  draft: Awaited<ReturnType<typeof loadPreparedOrderDraftByInvestmentId>>
  investmentId: string
  intentsAccountId: string
  openOrderId: string
  exitToTokenId: string
  slippageBps: number
}): args is {
  draft: NonNullable<
    Awaited<ReturnType<typeof loadPreparedOrderDraftByInvestmentId>>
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
  intentsAccountId: string
  openOrderId: string
  exitToTokenId: string
  slippageBps: number
  allowMatchingDraftResume: boolean
}): Promise<ExitPreparedDraftResolution> {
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

  return {
    kind: 'BLOCK',
    message: buildPreparedOrderResumeConflictUserMessage({
      kind: 'EXIT',
    }),
  }
}

function requireExitInvestmentAccess(
  investment: Awaited<ReturnType<typeof getInvestmentById>>,
  intentsAccountId: string,
): NonNullable<Awaited<ReturnType<typeof getInvestmentById>>> {
  if (!investment) {
    throw createAppError({
      domain: 'INVESTMENT',
      reason: 'NOT_FOUND',
      userMessage: 'Investment not found',
    })
  }

  if (investment.status !== 'RUNNING') {
    throw createAppError({
      domain: 'INVESTMENT',
      reason: 'STATE_RUNNING_REQUIRED',
      userMessage: 'Only RUNNING investments can be exited.',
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

  if (intentsAccountId !== investment.intentsAccountId) {
    throw createExitOwnerMismatchError({
      investmentId: investment.id,
      expectedIntentsAccountId: investment.intentsAccountId,
      actualIntentsAccountId: intentsAccountId,
    })
  }

  return investment
}

function toHoldingWeightBps(args: {
  holding: InvestmentHolding
  totalValueUsd: number
}): number {
  if (
    args.totalValueUsd > 0 &&
    typeof args.holding.valueUsd === 'number' &&
    Number.isFinite(args.holding.valueUsd) &&
    args.holding.valueUsd > 0
  ) {
    return Math.max(
      1,
      Math.min(
        10_000,
        Math.round((args.holding.valueUsd / args.totalValueUsd) * 10_000),
      ),
    )
  }

  return 1
}

function buildExitSellPlanFromHoldings(args: {
  holdingsSnapshot: InvestmentHoldingsSnapshot
  exitToTokenId?: string
}): Array<ExitSellPlanLeg> {
  const excludedAssetId = args.exitToTokenId?.trim()

  return args.holdingsSnapshot.holdings
    .filter(
      (holding) =>
        holding.amountBase > 0n &&
        (!excludedAssetId || holding.assetId !== excludedAssetId),
    )
    .map((holding, idx) => ({
      idx,
      originAssetId: holding.assetId,
      weightBps: toHoldingWeightBps({
        holding,
        totalValueUsd: args.holdingsSnapshot.totalValueUsd,
      }),
      token: {
        symbol: holding.symbol,
        ...(holding.icon ? { icon: holding.icon } : {}),
      },
      amountBase: holding.amountBase,
    }))
}

export function buildSerializedExitCloseRequirementsFromHoldings(
  holdingsSnapshot: InvestmentHoldingsSnapshot,
): InvestmentCloseRequirements {
  const sellPlan = buildExitSellPlanFromHoldings({
    holdingsSnapshot,
  })
  if (sellPlan.length === 0) {
    return {
      requirements: [],
      unavailableReason:
        'Exit is not available for this investment (no non-zero holdings).',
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
  exitToken: Token
  holdingsSnapshot: InvestmentHoldingsSnapshot
  intentsAccountId: string
  resumablePreparedDraft: PreparedOrderDraft | null
}> {
  const investment = requireExitInvestmentAccess(
    await getInvestmentById(input.investmentId),
    intentsAccountId,
  )

  const openOrderId = investment.openOrderId
  if (!openOrderId) {
    throw createExitStateError({
      investmentId: investment.id,
      userMessage: 'Investment is missing its open order.',
      input: {
        openOrderId,
      },
    })
  }

  let resumablePreparedDraft: PreparedOrderDraft | null = null
  const activeOrder = await getActiveOrderForInvestment({
    investmentId: investment.id,
  })
  if (activeOrder) {
    throw createExitConflictError({
      investmentId: investment.id,
      userMessage: ORDER_IN_PROGRESS_MESSAGE,
      input: {
        activeOrderId: activeOrder.id,
      },
    })
  }

  const resolution = await resolvePendingExitReservation({
    investmentId: investment.id,
    intentsAccountId,
    openOrderId,
    exitToTokenId: input.exitToTokenId,
    slippageBps: input.slippageBps,
    allowMatchingDraftResume: options?.allowMatchingDraftResume ?? false,
  })

  if (resolution.kind === 'BLOCK') {
    throw createExitConflictError({
      investmentId: investment.id,
      userMessage: resolution.message,
      input: {
        openOrderId,
        exitToTokenId: input.exitToTokenId,
        slippageBps: input.slippageBps,
      },
    })
  }

  if (resolution.kind === 'RESUME_DRAFT') {
    resumablePreparedDraft = resolution.draft
  }
  const exitToken = await getFundingTokenMeta(input.exitToTokenId)
  if (!exitToken) {
    throw createValidationAppError({
      reason: 'FIELD_INVALID',
      userMessage: 'Unsupported exit token (only USDC/USDT supported).',
      fieldErrors: [
        createFieldError({
          field: 'exitToTokenId',
          reason: 'FIELD_INVALID',
          message: 'Unsupported exit token (only USDC/USDT supported).',
        }),
      ],
      internalDebug: {
        entityId: investment.id,
        input: {
          exitToTokenId: input.exitToTokenId,
        },
      },
    })
  }

  return {
    investment,
    openOrderId,
    exitToken,
    holdingsSnapshot: await getInvestmentHoldings({
      investmentId: investment.id,
    }),
    intentsAccountId,
    resumablePreparedDraft,
  }
}

async function quoteExitOrderLegs(args: {
  investmentId: string
  bucketId: string
  holdingsSnapshot: InvestmentHoldingsSnapshot
  exitToken: Token
  intentsAccountId: string
  slippageBps: number
  dry?: boolean
}): Promise<{
  quote: ExitPreviewResult['quotePreview']
  quoteResponses: Array<Awaited<ReturnType<typeof oneClickQuote>>>
  quoteRequestsForOrder: Array<Record<string, unknown>>
  filteredSellPlan: Array<ExitSellPlanLeg>
  includedLegs: ExitPreviewResult['includedLegs']
  skippedLegs: Array<ExitPreviewSkippedLeg>
  skippedLegCount: number
  deadline: string
}> {
  const sellPlan = buildExitSellPlanFromHoldings({
    holdingsSnapshot: args.holdingsSnapshot,
    exitToTokenId: args.exitToken.id,
  })
  if (sellPlan.length === 0) {
    throw createAppError({
      domain: 'ORDER',
      reason: 'NO_NONZERO_LEGS',
      userMessage:
        'Exit is not available for this investment (no non-zero holdings to swap).',
      debug: {
        entityId: args.investmentId,
      },
      internalDebug: {
        entityId: args.investmentId,
      },
    })
  }

  const { referral } = getOneClickDefaults()
  const deadline = getOneClickDeadlineIso()
  const appFees = getOneClickAppFees()
  const quoteRequests = sellPlan.map((leg) =>
    buildExactInputQuoteRequest({
      dry: args.dry ?? false,
      slippageBps: args.slippageBps,
      originAsset: leg.originAssetId,
      depositType: 'INTENTS',
      destinationAsset: args.exitToken.id,
      amount: leg.amountBase.toString(),
      refundTo: args.intentsAccountId,
      refundType: 'INTENTS',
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
    throw buildOneClickQuoteAppError({
      err,
      context: 'EXIT',
      affectedRoutes: fatalQuotes.flatMap((result) =>
        result.planned ? [result.planned.originAssetId] : [],
      ),
      internalDebug: {
        investmentId: args.investmentId,
        skippedLegCount: skippedQuotes.length,
        fatalLegCount: fatalQuotes.length,
      },
    })
  }

  if (successfulQuotes.length === 0) {
    const amountFailure =
      skippedQuotes
        .map((result) => getOneClickQuoteAmountFailure(result.err))
        .find((failure) => failure !== null) ?? null
    const minimumDisplayAmount =
      amountFailure?.kind === 'MIN_BRIDGE_AMOUNT'
        ? amountFailure.minimumDisplayAmount
        : null
    const suffix = minimumDisplayAmount
      ? ` (minimum: ${minimumDisplayAmount})`
      : ''
    throw buildOneClickQuoteAppError({
      err: skippedQuotes[0]?.err ?? new Error('Failed to get quote'),
      context: 'EXIT',
      affectedRoutes: skippedQuotes.flatMap((result) =>
        result.planned ? [result.planned.originAssetId] : [],
      ),
      userMessage: `${buildOneClickQuoteErrorMessage({
        err: skippedQuotes[0]?.err ?? new Error('Failed to get quote'),
        context: 'EXIT',
      })}${suffix}`,
      internalDebug: {
        investmentId: args.investmentId,
        skippedLegCount: skippedQuotes.length,
      },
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

  const quote: ExitPreviewResult['quotePreview'] = {
    bucketId: args.bucketId,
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
        throw createAppError({
          domain: 'QUOTE',
          reason: 'RESPONSE_MISSING_INTERNAL',
          internalDebug: {
            entityId: args.investmentId,
            input: {
              legIndex: idx,
              originAssetId: planLeg.originAssetId,
            },
          },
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
        minOutAmountFormatted: res.quote.minAmountOut
          ? formatBaseUnits(
              BigInt(res.quote.minAmountOut),
              args.exitToken.decimals,
            )
          : undefined,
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

  const { investment, holdingsSnapshot, exitToken } =
    await loadExitPreparationContext(input, input.intentsAccountId)

  const quoted = await quoteExitOrderLegs({
    investmentId: investment.id,
    bucketId: investment.bucketId,
    holdingsSnapshot,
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
    dry: true,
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
    holdingsSnapshot,
    exitToken,
    resumablePreparedDraft,
  } = await loadExitPreparationContext(input, intentsAccountId, {
    allowMatchingDraftResume: true,
  })

  if (resumablePreparedDraft) {
    return resumablePreparedDraft
  }

  const quoted = await quoteExitOrderLegs({
    investmentId: investment.id,
    bucketId: investment.bucketId,
    holdingsSnapshot,
    exitToken,
    intentsAccountId,
    slippageBps: input.slippageBps,
    dry: false,
  })

  const swapLegs = quoted.quoteResponses.map((res, idx) => {
    const planned = quoted.filteredSellPlan.at(idx)
    if (!planned) {
      throw createAppError({
        domain: 'ORDER',
        reason: 'INVALID_EXIT_LEG_MAPPING_INTERNAL',
        internalDebug: {
          entityId: investment.id,
          input: {
            legIndex: idx,
            filteredSellPlanCount: quoted.filteredSellPlan.length,
            quoteResponseCount: quoted.quoteResponses.length,
          },
        },
      })
    }
    return buildPendingSwapLeg({
      res,
      destinationAssetId: exitToken.id,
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

  return draft
}

// Deprecated: retained temporarily for backward compatibility.
export const exitInvestmentOrder = prepareExitOrder
