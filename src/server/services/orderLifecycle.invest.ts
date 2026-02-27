import { TRPCError } from '@trpc/server'

import {
  applyQuoteResponsesToLegs,
  buildExactInputQuoteRequest,
  buildOneClickQuoteErrorMessage,
  buildPendingSwapLeg,
  buildSigningRequests,
  classifyOneClickQuoteError,
  dummyRefundToForChain,
  ensureOneClickConfigured,
  getFundingTokenTransferAssetId,
  prepareInvestSwapPlan,
} from './orderLifecycle.shared'
import {
  buildPreparedOrderDraft,
  healStalePendingOrderReservation,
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
import { getAppDb } from '@/server/db/appDb'
import { oneClickQuote } from '@/server/integrations/oneclick'
import { logger } from '@/server/lib/logger'
import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import { getInvestmentById, setPendingOrder } from '@/server/store/investments'
import {
  getOneClickAppFees,
  getOneClickDeadlineIso,
  getOneClickDefaults,
  normalizeOneClickChainSlug,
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
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Invalid bucket leg mapping',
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
    throw new TRPCError({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Missing quote failure details',
    })
  }

  const selectedFailure =
    failures.find((failure) => failure.kind !== 'TOO_SMALL_OR_UNROUTABLE') ??
    failures[0]
  const liquiditySymbols = failures
    .filter((failure) => failure.kind === 'NO_LIQUIDITY')
    .map((failure) => failure.legSymbol)

  logger.warn({
    event: 'invest_quote_failed',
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
  })

  throw new TRPCError({
    code: 'BAD_REQUEST',
    message: buildOneClickQuoteErrorMessage({
      err: selectedFailure.err,
      context: 'INVEST_PREVIEW',
      liquiditySymbols,
    }),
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
    const investment = await getInvestmentById(input.investmentId)
    if (!investment) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Investment not found',
      })
    }

    if (investment.status !== 'OPEN') {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Only OPEN investments can be previewed.',
      })
    }

    if (investment.intentsAccountId !== input.intentsAccountId) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Connected account does not match the investment owner.',
      })
    }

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

  const quoteRequests = swapLegs.map((swapLeg) =>
    buildExactInputQuoteRequest({
      dry: true,
      slippageBps: input.slippageBps,
      originAsset: swapLeg.fundingTokenId,
      depositType: input.depositType,
      destinationAsset: swapLeg.destinationAssetId,
      amount: swapLeg.amountBase.toString(),
      refundTo,
      refundType,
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

  const quoteResponses = quoteAttempts.map((attempt) => {
    if (!attempt.ok) {
      throw new TRPCError({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Missing invest quote response after success check',
      })
    }
    return attempt.res
  })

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
        ? 'Live quote preview via 1Click (dry run). Multi-chain funding enabled. USD values are display-only; do not use for business logic.'
        : 'Live quote preview via 1Click (dry run). USD values are display-only; do not use for business logic.',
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

  let investment = await getInvestmentById(input.investmentId)
  if (!investment) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Investment not found' })
  }

  if (investment.intentsAccountId !== intentsAccountId) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Connected wallet does not match the investment owner.',
    })
  }

  if (investment.status !== 'OPEN') {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Only OPEN investments can be funded.',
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
    disclaimer:
      'Execution via 1Click. USD values are display-only; do not use for business logic.',
  }

  const { referral } = getOneClickDefaults()
  const deadline = getOneClickDeadlineIso()
  const appFees = getOneClickAppFees()
  const depositType = 'INTENTS' as const
  const refundType = 'INTENTS' as const
  const refundTo = intentsAccountId

  const quoteRequests = swapPlan.map((swapLeg) =>
    buildExactInputQuoteRequest({
      dry: false,
      slippageBps: input.slippageBps,
      originAsset: swapLeg.fundingTokenId,
      depositType,
      destinationAsset: swapLeg.destinationAssetId,
      amount: swapLeg.amountBase.toString(),
      refundTo,
      refundType,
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

  const quoteResponses = quoteAttempts.map((attempt) => {
    if (!attempt.ok) {
      throw new TRPCError({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Missing invest quote response after success check',
      })
    }
    return attempt.res
  })
  applyQuoteResponsesToLegs(quote.legs, quoteResponses)

  const swapLegs = quoteResponses.map((res, idx) => {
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
  })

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

  const reserved = await setPendingOrder({
    investmentId: investment.id,
    pendingOrderId: draft.draftExecutionId,
    expectedStatus: 'OPEN',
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
export const confirmOrder = prepareInvestOrder
