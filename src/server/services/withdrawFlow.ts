import { authIdentity } from '@defuse-protocol/internal-utils'
import { TRPCError } from '@trpc/server'

import {
  buildExactInputQuoteRequest,
  buildOneClickQuoteErrorMessage,
  buildPendingSwapLeg,
  buildSigningRequests,
  classifyOneClickQuoteError,
  ensureOneClickConfigured,
} from './orderLifecycle.shared'

import type { UserChainType } from './orderLifecycle.types'

import { oneClickQuote, oneClickStatus } from '@/server/integrations/oneclick'
import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import { getIntentsBalance } from '@/server/services/wallet'
import {
  getOneClickAppFees,
  getOneClickDeadlineIso,
  getOneClickDefaults,
} from '@/server/utils/oneclick'
import { decimalToBaseUnits, formatBaseUnits } from '@/shared/domain/units'

const WITHDRAW_RECIPIENT_TYPE = 'DESTINATION_CHAIN' as const

export type WithdrawPreview = {
  correlationId: string
  signature: string
  deadline: string
  depositAddress: string
  depositMemo?: string
  amountIn: string
  amountInFormatted: string
  amountOut: string
  amountOutFormatted: string
  minAmountOut: string
  timeEstimateSec: number
  originAssetId: string
  destinationAssetId: string
  quoteRequest: Record<string, unknown>
}

export type WithdrawPrepareInput = {
  intentsAccountId: string
  originAssetId: string
  destinationAssetId: string
  amount: string
  recipient: string
  slippageBps: number
  userAddress: string
  userChainType: UserChainType
}

export type WithdrawPreviewInput = Omit<
  WithdrawPrepareInput,
  'userAddress' | 'userChainType'
>

export type WithdrawPrepared = {
  preview: WithdrawPreview
  signingRequests: ReturnType<typeof buildSigningRequests>
  quoteHashes: Array<string>
  statusKey: {
    depositAddress: string
    depositMemo?: string
  }
}

function normalizeRecipient(value: string): string {
  return value.trim()
}

function normalizeQuoteErrorMessage(err: unknown): string {
  const base = buildOneClickQuoteErrorMessage({ err, context: 'EXIT' })
  return base.replace(/^Exit\b/, 'Withdraw')
}

async function buildWithdrawQuote(args: {
  intentsAccountId: string
  originAssetId: string
  destinationAssetId: string
  amount: string
  recipient: string
  slippageBps: number
}): Promise<{
  preview: WithdrawPreview
  swapLeg: ReturnType<typeof buildPendingSwapLeg>
}> {
  ensureOneClickConfigured()

  const recipient = normalizeRecipient(args.recipient)
  if (!recipient) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Recipient is required.',
    })
  }

  const tokens = await getOneClickTokenList()

  const originToken = tokens.find(
    (token) => token.assetId === args.originAssetId,
  )
  if (!originToken) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Unsupported origin asset.',
    })
  }

  const destinationToken = tokens.find(
    (token) => token.assetId === args.destinationAssetId,
  )
  if (!destinationToken) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Unsupported destination asset.',
    })
  }

  let amountBase: bigint
  try {
    amountBase = decimalToBaseUnits(args.amount, originToken.decimals)
  } catch {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Invalid amount for selected origin asset.',
    })
  }

  if (amountBase <= 0n) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Amount must be > 0.' })
  }

  let intentsBalanceBase = 0n
  try {
    const rawBalance = await getIntentsBalance(
      args.intentsAccountId,
      args.originAssetId,
    )
    intentsBalanceBase = BigInt(rawBalance)
  } catch {
    throw new TRPCError({
      code: 'SERVICE_UNAVAILABLE',
      message: 'Unable to fetch Intents balance right now. Try again.',
    })
  }

  if (amountBase > intentsBalanceBase) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: `Insufficient ${originToken.symbol} balance in Intents. Available: ${formatBaseUnits(
        intentsBalanceBase,
        originToken.decimals,
      )}`,
    })
  }

  const { referral } = getOneClickDefaults()
  const deadline = getOneClickDeadlineIso()
  const appFees = getOneClickAppFees()

  const quoteRequest = buildExactInputQuoteRequest({
    dry: false,
    slippageBps: args.slippageBps,
    originAsset: args.originAssetId,
    depositType: 'INTENTS',
    destinationAsset: args.destinationAssetId,
    amount: amountBase.toString(),
    refundTo: args.intentsAccountId,
    refundType: 'INTENTS',
    recipient,
    recipientType: WITHDRAW_RECIPIENT_TYPE,
    deadline,
    referral,
    appFees,
  })

  let quoteResponse: Awaited<ReturnType<typeof oneClickQuote>>
  try {
    quoteResponse = await oneClickQuote(quoteRequest)
  } catch (err) {
    const kind = classifyOneClickQuoteError(err)
    throw new TRPCError({
      code:
        kind === 'UPSTREAM_UNAVAILABLE' ? 'SERVICE_UNAVAILABLE' : 'BAD_REQUEST',
      message: normalizeQuoteErrorMessage(err),
    })
  }

  const swapLeg = buildPendingSwapLeg({
    res: quoteResponse,
    destinationAssetId: args.destinationAssetId,
    fundingTokenId: args.originAssetId,
    depositType: 'INTENTS',
  })

  const preview: WithdrawPreview = {
    correlationId: quoteResponse.correlationId,
    signature: quoteResponse.signature,
    deadline,
    depositAddress: swapLeg.depositAddress,
    depositMemo: swapLeg.depositMemo,
    amountIn: quoteResponse.quote.amountIn,
    amountInFormatted: quoteResponse.quote.amountInFormatted,
    amountOut: quoteResponse.quote.amountOut,
    amountOutFormatted: quoteResponse.quote.amountOutFormatted,
    minAmountOut:
      quoteResponse.quote.minAmountOut ?? quoteResponse.quote.amountOut,
    timeEstimateSec: quoteResponse.quote.timeEstimate,
    originAssetId: args.originAssetId,
    destinationAssetId: args.destinationAssetId,
    quoteRequest,
  }

  return {
    preview,
    swapLeg,
  }
}

export async function previewWithdraw(
  input: WithdrawPreviewInput,
): Promise<WithdrawPreview> {
  const { preview } = await buildWithdrawQuote({
    intentsAccountId: input.intentsAccountId,
    originAssetId: input.originAssetId,
    destinationAssetId: input.destinationAssetId,
    amount: input.amount,
    recipient: input.recipient,
    slippageBps: input.slippageBps,
  })

  return preview
}

export async function prepareWithdraw(
  input: WithdrawPrepareInput,
): Promise<WithdrawPrepared> {
  ensureOneClickConfigured()

  const expectedIntentsAccountId = authIdentity.authHandleToIntentsUserId(
    input.userAddress,
    input.userChainType,
  )

  if (expectedIntentsAccountId !== input.intentsAccountId) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Connected wallet does not match the Intents account owner.',
    })
  }

  const { preview, swapLeg } = await buildWithdrawQuote({
    intentsAccountId: input.intentsAccountId,
    originAssetId: input.originAssetId,
    destinationAssetId: input.destinationAssetId,
    amount: input.amount,
    recipient: input.recipient,
    slippageBps: input.slippageBps,
  })

  const signingRequests = buildSigningRequests({
    swapLegs: [swapLeg],
    fallbackFundingTokenId: input.originAssetId,
    intentsAccountId: expectedIntentsAccountId,
    deadlineIso: preview.deadline,
    userChainType: input.userChainType,
  })

  return {
    preview,
    signingRequests,
    quoteHashes: [],
    statusKey: {
      depositAddress: preview.depositAddress,
      depositMemo: preview.depositMemo,
    },
  }
}

export async function getWithdrawStatus(input: {
  depositAddress: string
  depositMemo?: string
}): Promise<{
  status: string
  updatedAt: string
  swapDetails?: unknown
}> {
  ensureOneClickConfigured()

  const params: Record<string, string> = {
    depositAddress: input.depositAddress,
  }

  if (input.depositMemo) {
    params.depositMemo = input.depositMemo
  }

  const response = await oneClickStatus(params)

  return {
    status: response.status,
    updatedAt: response.updatedAt,
    ...(response.swapDetails ? { swapDetails: response.swapDetails } : {}),
  }
}
