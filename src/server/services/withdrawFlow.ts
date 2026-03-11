import { authIdentity } from '@defuse-protocol/internal-utils'

import {
  buildExactInputQuoteRequest,
  buildOneClickQuoteAppError,
  buildOneClickQuoteErrorMessage,
  buildPendingSwapLeg,
  buildSigningRequests,
  ensureOneClickConfigured,
} from './orderLifecycle.shared'

import type { UserChainType } from './orderLifecycle.types'
import type {
  OneClickQuoteResponse,
  OneClickTokenResponse,
} from '@/server/integrations/oneclick'

import { oneClickQuote, oneClickStatus } from '@/server/integrations/oneclick'
import {
  createAppError,
  createFieldError,
  createValidationAppError,
} from '@/server/lib/errors/appError'
import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import { getIntentsBalance } from '@/server/services/wallet'
import {
  getOneClickAppFees,
  getOneClickDeadlineIso,
  getOneClickDefaults,
  normalizeOneClickChainSlug,
} from '@/server/utils/oneclick'
import { decimalToBaseUnits, formatBaseUnits } from '@/shared/domain/units'

const WITHDRAW_RECIPIENT_TYPE = 'DESTINATION_CHAIN' as const

export type WithdrawPreview = {
  correlationId: string
  signature: string
  deadline: string
  depositAddress?: string
  depositMemo?: string
  amountIn: string
  amountInFormatted: string
  amountOut: string
  amountOutFormatted: string
  minAmountOut: string
  timeEstimateSec: number
  originAssetId: string
  destinationAssetId: string
  destinationChain?: string
  quoteRequest: Record<string, unknown>
}

export type WithdrawPrepareInput = {
  intentsAccountId: string
  originAssetId: string
  destinationAssetId: string
  destinationChain?: string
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

type WithdrawContext = {
  intentsAccountId: string
  originAssetId: string
  destinationAssetId: string
  recipient: string
  amountBase: bigint
  originToken: OneClickTokenResponse
  destinationChain: string
}

function normalizeRecipient(value: string): string {
  return value.trim()
}

function normalizeQuoteErrorMessage(err: unknown): string {
  const base = buildOneClickQuoteErrorMessage({ err, context: 'EXIT' })
  return base.replace(/^Exit\b/, 'Withdraw')
}

function normalizeChainSlug(value: string | undefined): string | null {
  if (!value) return null
  const normalized = normalizeOneClickChainSlug(value)
  return normalized.trim().toLowerCase() || null
}

function buildErrorInternalDebug(args: {
  err: unknown
  input?: Record<string, unknown>
}) {
  return {
    input: {
      ...(args.input ?? {}),
    },
    causeName: args.err instanceof Error ? args.err.name : undefined,
    causeMessage:
      args.err instanceof Error ? args.err.message : String(args.err),
    stack: args.err instanceof Error ? args.err.stack : undefined,
  }
}

async function resolveWithdrawContext(args: {
  intentsAccountId: string
  originAssetId: string
  destinationAssetId: string
  destinationChain?: string
  amount: string
  recipient: string
}): Promise<WithdrawContext> {
  ensureOneClickConfigured()

  const recipient = normalizeRecipient(args.recipient)
  if (!recipient) {
    throw createValidationAppError({
      reason: 'FIELD_REQUIRED',
      userMessage: 'Recipient is required.',
      fieldErrors: [
        createFieldError({
          field: 'recipient',
          reason: 'FIELD_REQUIRED',
          message: 'Recipient is required.',
        }),
      ],
      internalDebug: {
        input: {
          recipient: args.recipient,
        },
      },
    })
  }

  const tokens = await getOneClickTokenList()
  const originToken = tokens.find(
    (token) => token.assetId === args.originAssetId,
  )
  if (!originToken) {
    throw createAppError({
      domain: 'WITHDRAW',
      reason: 'ORIGIN_ASSET_UNSUPPORTED',
      debug: {
        entityId: args.originAssetId,
      },
      internalDebug: {
        input: {
          originAssetId: args.originAssetId,
        },
      },
    })
  }

  const destinationToken = tokens.find(
    (token) => token.assetId === args.destinationAssetId,
  )
  if (!destinationToken) {
    throw createAppError({
      domain: 'WITHDRAW',
      reason: 'DESTINATION_ASSET_UNSUPPORTED',
      debug: {
        entityId: args.destinationAssetId,
      },
      internalDebug: {
        input: {
          destinationAssetId: args.destinationAssetId,
        },
      },
    })
  }

  const destinationChainFromAsset = normalizeChainSlug(
    destinationToken.blockchain,
  )
  const destinationChain = normalizeChainSlug(args.destinationChain)
  const resolvedDestinationChain = destinationChain ?? destinationChainFromAsset
  if (!resolvedDestinationChain) {
    throw createAppError({
      domain: 'WITHDRAW',
      reason: 'DESTINATION_CHAIN_UNKNOWN',
      debug: {
        fieldErrors: [
          createFieldError({
            field: 'destinationChain',
            reason: 'FIELD_REQUIRED',
            message: 'Destination chain is required.',
          }),
        ],
      },
      internalDebug: {
        input: {
          destinationAssetId: args.destinationAssetId,
          destinationChain: args.destinationChain,
          destinationChainFromAsset,
        },
      },
    })
  }

  if (
    destinationChain &&
    destinationChainFromAsset &&
    destinationChain !== destinationChainFromAsset
  ) {
    throw createAppError({
      domain: 'WITHDRAW',
      reason: 'DESTINATION_CHAIN_UNSUPPORTED',
      debug: {
        entityId: args.destinationAssetId,
        fieldErrors: [
          createFieldError({
            field: 'destinationChain',
            reason: 'FIELD_INVALID',
            message: 'Destination chain is not supported.',
          }),
        ],
      },
      internalDebug: {
        input: {
          destinationAssetId: args.destinationAssetId,
          destinationChain,
          destinationChainFromAsset,
        },
      },
    })
  }

  let amountBase: bigint
  try {
    amountBase = decimalToBaseUnits(args.amount, originToken.decimals)
  } catch (err) {
    throw createValidationAppError({
      reason: 'FIELD_INVALID',
      userMessage: 'Invalid amount for selected origin asset.',
      fieldErrors: [
        createFieldError({
          field: 'amount',
          reason: 'INVALID_DECIMAL_STRING',
          message: 'Invalid amount for selected origin asset.',
        }),
      ],
      internalDebug: {
        ...buildErrorInternalDebug({
          err,
          input: {
            amount: args.amount,
            originAssetId: args.originAssetId,
            originDecimals: originToken.decimals,
          },
        }),
      },
    })
  }

  if (amountBase <= 0n) {
    throw createAppError({
      domain: 'VALIDATION',
      reason: 'AMOUNT_NON_POSITIVE',
      debug: {
        fieldErrors: [
          createFieldError({
            field: 'amount',
            reason: 'AMOUNT_NON_POSITIVE',
          }),
        ],
      },
      internalDebug: {
        input: {
          amount: args.amount,
          amountBase: amountBase.toString(),
        },
      },
    })
  }

  let intentsBalanceBase = 0n
  try {
    const rawBalance = await getIntentsBalance(
      args.intentsAccountId,
      args.originAssetId,
    )
    intentsBalanceBase = BigInt(rawBalance)
  } catch (err) {
    throw createAppError({
      domain: 'WALLET',
      reason: 'BALANCE_QUERY_FAILED',
      internalDebug: {
        ...buildErrorInternalDebug({
          err,
          input: {
            intentsAccountId: args.intentsAccountId,
            originAssetId: args.originAssetId,
          },
        }),
      },
    })
  }

  if (amountBase > intentsBalanceBase) {
    const available = formatBaseUnits(intentsBalanceBase, originToken.decimals)
    throw createAppError({
      domain: 'WITHDRAW',
      reason: 'INTENTS_BALANCE_INSUFFICIENT',
      userMessage: `Insufficient ${originToken.symbol} balance in Intents. Available: ${available}`,
      debug: {
        entityId: args.originAssetId,
        fieldErrors: [
          createFieldError({
            field: 'amount',
            reason: 'FIELD_INVALID',
            message: `Insufficient ${originToken.symbol} balance in Intents.`,
          }),
        ],
      },
      internalDebug: {
        input: {
          intentsAccountId: args.intentsAccountId,
          originAssetId: args.originAssetId,
          amountBase: amountBase.toString(),
          intentsBalanceBase: intentsBalanceBase.toString(),
        },
      },
    })
  }

  return {
    intentsAccountId: args.intentsAccountId,
    originAssetId: args.originAssetId,
    destinationAssetId: args.destinationAssetId,
    recipient,
    amountBase,
    originToken,
    destinationChain: resolvedDestinationChain,
  }
}

async function quoteWithdrawViaOneClick(args: {
  context: WithdrawContext
  slippageBps: number
  dry: boolean
}): Promise<{
  preview: WithdrawPreview
  quoteResponse: OneClickQuoteResponse
}> {
  const { referral } = getOneClickDefaults()
  const deadline = getOneClickDeadlineIso()
  const appFees = getOneClickAppFees()

  const quoteRequest = buildExactInputQuoteRequest({
    dry: args.dry,
    slippageBps: args.slippageBps,
    originAsset: args.context.originAssetId,
    depositType: 'INTENTS',
    destinationAsset: args.context.destinationAssetId,
    amount: args.context.amountBase.toString(),
    refundTo: args.context.intentsAccountId,
    refundType: 'INTENTS',
    recipient: args.context.recipient,
    recipientType: WITHDRAW_RECIPIENT_TYPE,
    deadline,
    referral,
    appFees,
  })

  let quoteResponse: OneClickQuoteResponse
  try {
    quoteResponse = await oneClickQuote(quoteRequest)
  } catch (err) {
    throw buildOneClickQuoteAppError({
      err,
      context: 'EXIT',
      userMessage: normalizeQuoteErrorMessage(err),
      internalDebug: {
        mode: 'ONECLICK_WITHDRAW',
        quoteMode: args.dry ? 'PREVIEW' : 'PREPARE',
        originAssetId: args.context.originAssetId,
        destinationAssetId: args.context.destinationAssetId,
        destinationChain: args.context.destinationChain,
        recipient: args.context.recipient,
        amountBase: args.context.amountBase.toString(),
        quoteRequest,
      },
    })
  }

  const preview: WithdrawPreview = {
    correlationId: quoteResponse.correlationId,
    signature: quoteResponse.signature,
    deadline,
    depositAddress: quoteResponse.quote.depositAddress,
    depositMemo: quoteResponse.quote.depositMemo,
    amountIn: quoteResponse.quote.amountIn,
    amountInFormatted: quoteResponse.quote.amountInFormatted,
    amountOut: quoteResponse.quote.amountOut,
    amountOutFormatted: quoteResponse.quote.amountOutFormatted,
    minAmountOut:
      quoteResponse.quote.minAmountOut ?? quoteResponse.quote.amountOut,
    timeEstimateSec: quoteResponse.quote.timeEstimate,
    originAssetId: args.context.originAssetId,
    destinationAssetId: args.context.destinationAssetId,
    destinationChain: args.context.destinationChain,
    quoteRequest,
  }

  return {
    preview,
    quoteResponse,
  }
}

export async function previewWithdraw(
  input: WithdrawPreviewInput,
): Promise<WithdrawPreview> {
  const context = await resolveWithdrawContext(input)
  const { preview } = await quoteWithdrawViaOneClick({
    context,
    slippageBps: input.slippageBps,
    dry: true,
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
    throw createAppError({
      domain: 'WALLET',
      reason: 'CONNECTED_ACCOUNT_MISMATCH',
      internalDebug: {
        input: {
          expectedIntentsAccountId,
          intentsAccountId: input.intentsAccountId,
          userAddress: input.userAddress,
          userChainType: input.userChainType,
        },
      },
    })
  }

  const context = await resolveWithdrawContext(input)
  const { preview, quoteResponse } = await quoteWithdrawViaOneClick({
    context,
    slippageBps: input.slippageBps,
    dry: false,
  })

  const swapLeg = buildPendingSwapLeg({
    res: quoteResponse,
    destinationAssetId: input.destinationAssetId,
    fundingTokenId: input.originAssetId,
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
      depositAddress: swapLeg.depositAddress,
      depositMemo: swapLeg.depositMemo,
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
