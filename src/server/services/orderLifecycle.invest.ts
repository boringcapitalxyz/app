import { authIdentity } from '@defuse-protocol/internal-utils'
import { TRPCError } from '@trpc/server'

import {
  applyQuoteResponsesToLegs,
  buildExactInputQuoteRequest,
  buildPendingSwapLeg,
  buildSigningRequests,
  dummyRefundToForChain,
  ensureOneClickConfigured,
  getFundingTokenTransferAssetId,
  prepareInvestSwapPlan,
} from './orderLifecycle.shared'
import type { Order, QuotePreview } from '@/shared/domain/types'

import type {
  ConfirmOrderInput,
  PreviewOrderInput,
} from './orderLifecycle.types'
import { oneClickQuote } from '@/server/integrations/oneclick'
import { appendOrderLegQuotes } from '@/server/services/orderLedger'
import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import { getInvestmentById, setPendingOrder } from '@/server/store/investments'
import { upsertMockOrder } from '@/server/store/orders'
import {
  getOneClickAppFees,
  getOneClickDeadlineIso,
  getOneClickDefaults,
  normalizeOneClickChainSlug,
} from '@/server/utils/oneclick'

export async function previewOrder(
  input: PreviewOrderInput,
): Promise<QuotePreview> {
  ensureOneClickConfigured()

  const {
    bucket,
    fundingToken,
    legs,
    swapPlan: swapLegs,
  } = await prepareInvestSwapPlan({
    bucketId: input.bucketId,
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
      oneClickQuote(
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
      ),
    ),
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
        ? 'Live quote preview via 1Click (dry run). Multi-chain funding enabled. USD values are display-only; do not use for business logic.'
        : 'Live quote preview via 1Click (dry run). USD values are display-only; do not use for business logic.',
  }
}

export async function confirmOrder(input: ConfirmOrderInput) {
  ensureOneClickConfigured()

  const intentsAccountId = authIdentity.authHandleToIntentsUserId(
    input.userAddress,
    input.userChainType,
  )

  const investment = await getInvestmentById(input.investmentId)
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

  const { bucket, fundingToken, legs, swapPlan } = await prepareInvestSwapPlan({
    bucketId: investment.bucketId,
    bucketVersion: investment.bucketVersion,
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

  const quoteResponses = await Promise.all(
    quoteRequests.map((request) => oneClickQuote(request)),
  )
  applyQuoteResponsesToLegs(quote.legs, quoteResponses)

  const now = new Date()
  const orderId = crypto.randomUUID()
  const order: Order = {
    id: orderId,
    investmentId: investment.id,
    bucketId: bucket.id,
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

  await setPendingOrder({
    investmentId: investment.id,
    pendingOrderId: orderId,
    expectedStatus: 'OPEN',
    now,
  })

  const saved = await upsertMockOrder(order)
  await appendOrderLegQuotes({
    orderId: saved.id,
    quoteRequests,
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
