import { authIdentity } from '@defuse-protocol/internal-utils'
import { TRPCError } from '@trpc/server'

import {
  buildExactInputQuoteRequest,
  buildExitSellPlan,
  buildOneClickQuoteErrorMessage,
  buildPendingSwapLeg,
  buildSigningRequests,
  ensureOneClickConfigured,
  isOneClickBridgeAmountTooLowError,
  isOneClickQuoteTooSmallOrUnroutableError,
} from './orderLifecycle.shared'
import type { Order, QuotePreview } from '@/shared/domain/types'

import type { ExitInvestmentInput } from './orderLifecycle.types'
import { oneClickQuote } from '@/server/integrations/oneclick'
import { getFundingTokenMeta } from '@/server/services/fundingTokens'
import { appendOrderLegQuotes } from '@/server/services/orderLedger'
import { getInvestmentById, setPendingOrder } from '@/server/store/investments'
import { getMockOrder, upsertMockOrder } from '@/server/store/orders'
import {
  getOneClickAppFees,
  getOneClickDeadlineIso,
  getOneClickDefaults,
  parseOneClickBridgeMinAmount,
} from '@/server/utils/oneclick'

export async function exitInvestmentOrder(input: ExitInvestmentInput) {
  ensureOneClickConfigured()

  const investment = await getInvestmentById(input.investmentId)
  if (!investment) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Investment not found' })
  }

  if (investment.status !== 'RUNNING') {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Only RUNNING investments can be exited.',
    })
  }

  const intentsAccountId = authIdentity.authHandleToIntentsUserId(
    input.userAddress,
    input.userChainType,
  )
  if (intentsAccountId !== investment.intentsAccountId) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Connected wallet does not match the investment owner.',
    })
  }

  if (investment.pendingOrderId) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Investment has an order in progress.',
    })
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

  const quoteRequests = sellPlan.map((leg) =>
    buildExactInputQuoteRequest({
      dry: false,
      slippageBps: input.slippageBps,
      originAsset: leg.originAssetId,
      depositType,
      destinationAsset: exitToken.id,
      amount: leg.amountBase.toString(),
      refundTo,
      refundType,
      recipient: intentsAccountId,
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
  const skippedLegCount = skippedQuotes.length

  const quote: QuotePreview = {
    bucketId: investmentOrder.bucketId,
    fundingTokenId: exitToken.id,
    fundingTokenTransferAssetId: undefined,
    fundingToken: {
      symbol: exitToken.symbol,
      icon: exitToken.icon,
    },
    kind: 'EXIT',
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
        ? ` Skipped ${skippedLegCount} small leg(s); remaining dust stays in Intents.`
        : ''
    }`,
  }

  const now = new Date()
  const orderId = crypto.randomUUID()
  const order: Order = {
    id: orderId,
    investmentId: investment.id,
    bucketId: investmentOrder.bucketId,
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

  const pendingOrderSet = await setPendingOrder({
    investmentId: investment.id,
    pendingOrderId: orderId,
    expectedStatus: 'RUNNING',
    now,
  })
  if (!pendingOrderSet) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Investment has an order in progress.',
    })
  }

  const saved = await upsertMockOrder(order)
  await appendOrderLegQuotes({
    orderId: saved.id,
    quoteRequests: quoteRequestsForOrder,
    quoteResponses,
    isDryRun: false,
    quotedAt: now,
  })

  const signingRequests = buildSigningRequests({
    swapLegs: saved.swapLegs,
    fallbackFundingTokenId: saved.quote.fundingTokenId,
    intentsAccountId,
    deadlineIso: deadline,
    userChainType: input.userChainType,
  })

  return { order: saved, signingRequests }
}
