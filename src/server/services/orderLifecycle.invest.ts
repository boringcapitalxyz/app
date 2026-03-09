import {
  applyQuoteResponsesToLegs,
  buildExactInputQuoteRequest,
  buildOneClickQuoteAppError,
  buildPendingSwapLeg,
  buildSigningRequests,
  classifyOneClickQuoteError,
  ensureOneClickConfigured,
  getFundingTokenTransferAssetId,
  prepareInvestSwapPlan,
} from './orderLifecycle.shared'
import {
  buildPreparedOrderDraft,
  deletePreparedOrderDraft,
  loadPreparedOrderDraftByInvestmentId,
  persistPreparedOrderDraft,
} from './orderLifecycle.prepared'
import type { OneClickQuoteErrorKind } from './orderLifecycle.shared'
import type {
  AuthenticatedOrderUser,
  PrepareInvestInput,
  PreparedOrderDraft,
  PreviewOrderInput,
} from './orderLifecycle.types'
import type { QuotePreview } from '@/shared/domain/types'
import { oneClickQuote } from '@/server/integrations/oneclick'
import { createAppError } from '@/server/lib/errors/appError'
import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import { getInvestmentById } from '@/server/store/investments'
import { getActiveOrderForInvestment } from '@/server/store/orders'
import {
  getOneClickAppFees,
  getOneClickDeadlineIso,
  getOneClickDefaults,
} from '@/server/utils/oneclick'

type InvestQuoteRequestPayload = Parameters<typeof oneClickQuote>[0]

type InvestQuoteAttempt =
  | {
      idx: number
      request: InvestQuoteRequestPayload
      destinationAssetId: string
      fundingTokenId: string
      legSymbol: string
      ok: true
      res: Awaited<ReturnType<typeof oneClickQuote>>
    }
  | {
      idx: number
      request: InvestQuoteRequestPayload
      destinationAssetId: string
      fundingTokenId: string
      legSymbol: string
      ok: false
      err: unknown
      kind: OneClickQuoteErrorKind
    }

function normalizeInvestLegLabel(
  legSymbol: string | undefined,
  destinationAssetId: string,
): string {
  const symbol = legSymbol?.trim()
  if (symbol) return symbol
  return destinationAssetId
}

async function quoteInvestLegs(args: {
  quoteRequests: Array<InvestQuoteRequestPayload>
  swapPlan: Array<{
    destinationAssetId: string
    fundingTokenId: string
  }>
  quoteLegs: QuotePreview['legs']
}): Promise<Array<InvestQuoteAttempt>> {
  return await Promise.all(
    args.quoteRequests.map(async (request, idx) => {
      const swapLeg = args.swapPlan.at(idx)
      if (!swapLeg) {
        throw createAppError({
          domain: 'ORDER',
          reason: 'INVALID_BUCKET_LEG_MAPPING_INTERNAL',
          internalDebug: {
            input: {
              legIndex: idx,
              quoteRequestCount: args.quoteRequests.length,
              swapPlanCount: args.swapPlan.length,
            },
          },
        })
      }

      const legSymbol = normalizeInvestLegLabel(
        args.quoteLegs.at(idx)?.token?.symbol,
        swapLeg.destinationAssetId,
      )

      try {
        const res = await oneClickQuote(request)
        return {
          idx,
          request,
          destinationAssetId: swapLeg.destinationAssetId,
          fundingTokenId: swapLeg.fundingTokenId,
          legSymbol,
          ok: true as const,
          res,
        }
      } catch (err) {
        return {
          idx,
          request,
          destinationAssetId: swapLeg.destinationAssetId,
          fundingTokenId: swapLeg.fundingTokenId,
          legSymbol,
          ok: false as const,
          err,
          kind: classifyOneClickQuoteError(err),
        }
      }
    }),
  )
}

function throwInvestQuoteFailure(args: {
  context: 'preview' | 'prepare'
  bucketId: string
  spendAmount: string
  attempts: Array<InvestQuoteAttempt>
}): never {
  const failures = args.attempts.filter(
    (attempt): attempt is Extract<InvestQuoteAttempt, { ok: false }> =>
      !attempt.ok,
  )
  if (failures.length === 0) {
    throw createAppError({
      domain: 'QUOTE',
      reason: 'RESPONSE_MISSING_INTERNAL',
      internalDebug: {
        input: {
          context: args.context,
          bucketId: args.bucketId,
          spendAmount: args.spendAmount,
          attemptCount: args.attempts.length,
        },
      },
    })
  }

  const selectedFailure =
    failures.find((failure) => failure.kind !== 'TOO_SMALL_OR_UNROUTABLE') ??
    failures[0]
  const liquiditySymbols = failures
    .filter((failure) => failure.kind === 'NO_LIQUIDITY')
    .map((failure) => failure.legSymbol)

  throw buildOneClickQuoteAppError({
    err: selectedFailure.err,
    context: 'INVEST_PREVIEW',
    liquiditySymbols,
    affectedRoutes: failures.map((failure) => failure.destinationAssetId),
    internalDebug: {
      context: args.context,
      bucketId: args.bucketId,
      spendAmount: args.spendAmount,
      failedLegCount: failures.length,
      failedLegs: failures.map((failure) => ({
        destinationAssetId: failure.destinationAssetId,
        fundingTokenId: failure.fundingTokenId,
        legSymbol: failure.legSymbol,
        kind: failure.kind,
      })),
    },
  })
}

function requireOwnedOpenInvestment(args: {
  investment: Awaited<ReturnType<typeof getInvestmentById>>
  investmentId: string
  intentsAccountId: string
  openRequiredMessage: string
  ownerMismatchMessage: string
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

  if (investment.status !== 'OPEN') {
    throw createAppError({
      domain: 'INVESTMENT',
      reason: 'STATE_OPEN_REQUIRED',
      userMessage: args.openRequiredMessage,
      debug: {
        entityId: args.investmentId,
      },
      internalDebug: {
        entityId: args.investmentId,
        input: {
          currentStatus: investment.status,
        },
      },
    })
  }

  if (investment.intentsAccountId !== args.intentsAccountId) {
    throw createAppError({
      domain: 'INVESTMENT',
      reason: 'OWNER_MISMATCH',
      userMessage: args.ownerMismatchMessage,
      debug: {
        entityId: args.investmentId,
      },
      internalDebug: {
        entityId: args.investmentId,
        input: {
          expectedIntentsAccountId: investment.intentsAccountId,
          actualIntentsAccountId: args.intentsAccountId,
        },
      },
    })
  }

  return investment
}

function requireSuccessfulQuoteResponses(
  attempts: Array<InvestQuoteAttempt>,
  stage: 'preview' | 'prepare',
): Array<Awaited<ReturnType<typeof oneClickQuote>>> {
  return attempts.map((attempt) => {
    if (!attempt.ok) {
      throw createAppError({
        domain: 'QUOTE',
        reason: 'RESPONSE_MISSING_INTERNAL',
        internalDebug: {
          input: {
            stage,
            legIndex: attempt.idx,
            destinationAssetId: attempt.destinationAssetId,
            fundingTokenId: attempt.fundingTokenId,
          },
        },
      })
    }
    return attempt.res
  })
}

function buildInvestPendingSwapLeg(args: {
  attemptIndex: number
  response: Awaited<ReturnType<typeof oneClickQuote>>
  planned:
    | {
        destinationAssetId: string
        fundingTokenId: string
      }
    | undefined
}) {
  if (!args.planned?.destinationAssetId || !args.planned.fundingTokenId) {
    throw createAppError({
      domain: 'ORDER',
      reason: 'INVALID_BUCKET_LEG_MAPPING_INTERNAL',
      internalDebug: {
        input: {
          legIndex: args.attemptIndex,
          planned: args.planned,
        },
      },
    })
  }

  return buildPendingSwapLeg({
    res: args.response,
    destinationAssetId: args.planned.destinationAssetId,
    fundingTokenId: args.planned.fundingTokenId,
  })
}

export async function previewOrder(
  input: PreviewOrderInput,
): Promise<QuotePreview> {
  ensureOneClickConfigured()

  let bucketId = input.bucketId
  let bucketVersion: number | undefined
  let componentsOverride = input.components

  if (input.investmentId) {
    const investment = requireOwnedOpenInvestment({
      investment: await getInvestmentById(input.investmentId),
      investmentId: input.investmentId,
      intentsAccountId: input.intentsAccountId,
      openRequiredMessage: 'Only OPEN investments can be previewed.',
      ownerMismatchMessage:
        'Connected account does not match the investment owner.',
    })

    bucketId = investment.bucketId
    bucketVersion = investment.bucketVersion
    componentsOverride = investment.componentsSnapshot ?? input.components
  }

  const {
    bucket,
    fundingToken,
    legs,
    swapPlan: swapLegs,
  } = await prepareInvestSwapPlan({
    bucketId,
    bucketVersion,
    componentsOverride,
    funding: input.funding,
    spendAmount: input.spendAmount,
    slippageBps: input.slippageBps,
  })

  const { referral } = getOneClickDefaults()
  const deadline = getOneClickDeadlineIso()
  const appFees = getOneClickAppFees()

  const oneClickTokens = await getOneClickTokenList()
  const tokenInfo = oneClickTokens.find((t) => t.assetId === fundingToken.id)
  const fundingTokenTransferAssetId =
    tokenInfo && tokenInfo.assetId.startsWith('1cs_v1:')
      ? tokenInfo.assetId
      : undefined

  const quoteRequests = swapLegs.map((swapLeg) =>
    buildExactInputQuoteRequest({
      dry: true,
      slippageBps: input.slippageBps,
      originAsset: swapLeg.fundingTokenId,
      depositType: 'INTENTS',
      destinationAsset: swapLeg.destinationAssetId,
      amount: swapLeg.amountBase.toString(),
      refundTo: input.intentsAccountId,
      refundType: 'INTENTS',
      recipient: input.intentsAccountId,
      deadline,
      referral,
      appFees,
    }),
  )

  const quoteAttempts = await quoteInvestLegs({
    quoteRequests,
    swapPlan: swapLegs,
    quoteLegs: legs,
  })
  if (quoteAttempts.some((attempt) => !attempt.ok)) {
    throwInvestQuoteFailure({
      context: 'preview',
      bucketId: bucket.id,
      spendAmount: input.spendAmount,
      attempts: quoteAttempts,
    })
  }

  const quoteResponses = requireSuccessfulQuoteResponses(
    quoteAttempts,
    'preview',
  )
  applyQuoteResponsesToLegs(legs, quoteResponses)

  return {
    bucketId: bucket.id,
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
        ? 'Live quote preview via 1Click (dry run). Multi-chain funding enabled. USD values are display-only.'
        : 'Live quote preview via 1Click (dry run). USD values are display-only.',
  }
}

export async function prepareInvestOrder(
  input: PrepareInvestInput,
  user: AuthenticatedOrderUser,
): Promise<PreparedOrderDraft> {
  ensureOneClickConfigured()

  const intentsAccountId = user.intentsAccountId as Parameters<
    typeof buildSigningRequests
  >[0]['intentsAccountId']

  const investment = requireOwnedOpenInvestment({
    investment: await getInvestmentById(input.investmentId),
    investmentId: input.investmentId,
    intentsAccountId,
    openRequiredMessage: 'Only OPEN investments can be funded.',
    ownerMismatchMessage:
      'Connected wallet does not match the investment owner.',
  })

  const activeOrder = await getActiveOrderForInvestment({
    investmentId: investment.id,
  })
  if (activeOrder) {
    throw createAppError({
      domain: 'ORDER',
      reason: 'ALREADY_IN_PROGRESS',
      userMessage: 'Investment has an order in progress.',
      debug: {
        entityId: investment.id,
      },
      internalDebug: {
        entityId: investment.id,
        input: {
          activeOrderId: activeOrder.id,
        },
      },
    })
  }

  const existingDraft = await loadPreparedOrderDraftByInvestmentId({
    investmentId: investment.id,
  })
  if (existingDraft?.isExpired) {
    await deletePreparedOrderDraft({
      draftExecutionId: existingDraft.draft.draftExecutionId,
    })
  } else if (existingDraft) {
    throw createAppError({
      domain: 'ORDER',
      reason: 'ALREADY_IN_PROGRESS',
      userMessage: 'Investment has an order in progress.',
      debug: {
        entityId: investment.id,
      },
      internalDebug: {
        entityId: investment.id,
        input: {
          draftExecutionId: existingDraft.draft.draftExecutionId,
        },
      },
    })
  }

  const { bucket, fundingToken, legs, swapPlan } = await prepareInvestSwapPlan({
    bucketId: investment.bucketId,
    bucketVersion: investment.bucketVersion,
    componentsOverride: investment.componentsSnapshot,
    funding: input.funding,
    spendAmount: input.spendAmount,
    slippageBps: input.slippageBps,
  })

  const quote: QuotePreview = {
    bucketId: bucket.id,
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
    disclaimer: 'Execution via 1Click. USD values are display-only.',
  }

  const { referral } = getOneClickDefaults()
  const deadline = getOneClickDeadlineIso()
  const appFees = getOneClickAppFees()
  const quoteRequests = swapPlan.map((swapLeg) =>
    buildExactInputQuoteRequest({
      dry: false,
      slippageBps: input.slippageBps,
      originAsset: swapLeg.fundingTokenId,
      depositType: 'INTENTS',
      destinationAsset: swapLeg.destinationAssetId,
      amount: swapLeg.amountBase.toString(),
      refundTo: intentsAccountId,
      refundType: 'INTENTS',
      recipient: intentsAccountId,
      deadline,
      referral,
      appFees,
    }),
  )

  const quoteAttempts = await quoteInvestLegs({
    quoteRequests,
    swapPlan,
    quoteLegs: quote.legs,
  })
  if (quoteAttempts.some((attempt) => !attempt.ok)) {
    throwInvestQuoteFailure({
      context: 'prepare',
      bucketId: bucket.id,
      spendAmount: input.spendAmount,
      attempts: quoteAttempts,
    })
  }

  const quoteResponses = requireSuccessfulQuoteResponses(
    quoteAttempts,
    'prepare',
  )
  applyQuoteResponsesToLegs(quote.legs, quoteResponses)

  const swapLegs = quoteResponses.map((response, idx) =>
    buildInvestPendingSwapLeg({
      attemptIndex: idx,
      response,
      planned: swapPlan.at(idx),
    }),
  )

  const signingRequests = buildSigningRequests({
    swapLegs,
    fallbackFundingTokenId: quote.fundingTokenId,
    intentsAccountId,
    deadlineIso: deadline,
    userChainType: user.userChainType,
  })

  const now = new Date()
  const { draft, payload } = buildPreparedOrderDraft({
    kind: 'INVEST',
    investmentId: investment.id,
    intentsAccountId,
    expectedInvestmentStatus: 'OPEN',
    quotePreview: quote,
    swapLegs,
    signingRequests,
    quoteRequests,
    quoteResponses,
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
export const confirmOrder = prepareInvestOrder
