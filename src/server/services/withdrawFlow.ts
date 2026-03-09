import { authIdentity } from '@defuse-protocol/internal-utils'

import {
  buildExactInputQuoteRequest,
  buildOneClickQuoteAppError,
  buildOneClickQuoteErrorMessage,
  buildPendingSwapLeg,
  buildSigningRequests,
  buildSigningRequestsFromIntents,
  ensureOneClickConfigured,
} from './orderLifecycle.shared'

import type { UserChainType } from './orderLifecycle.types'
import type { OneClickTokenResponse } from '@/server/integrations/oneclick'
import type { NearDirectWithdrawalEstimate } from '@/server/services/withdrawDirect'

import { oneClickQuote, oneClickStatus } from '@/server/integrations/oneclick'
import {
  createAppError,
  createFieldError,
  createValidationAppError,
  isAppError,
} from '@/server/lib/errors/appError'
import { isNearDirectWithdrawEnabled } from '@/server/services/withdrawDirectConfig'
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

export type WithdrawExecutionMode = 'ONECLICK' | 'NEAR_DIRECT'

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
  executionMode?: WithdrawExecutionMode
  feeAmount?: string
  feeAmountFormatted?: string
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
  } | null
}

type WithdrawContext = {
  intentsAccountId: string
  originAssetId: string
  destinationAssetId: string
  recipient: string
  amountBase: bigint
  originToken: OneClickTokenResponse
  destinationToken: OneClickTokenResponse
  destinationChain: string
  executionMode: WithdrawExecutionMode
}

type NearDirectPrepared = NearDirectWithdrawalEstimate & {
  intents: Parameters<typeof buildSigningRequestsFromIntents>[0]['intents']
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

function getErrorName(err: unknown): string | null {
  if (err instanceof Error) return err.name
  if (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    typeof err.name === 'string'
  ) {
    return err.name
  }
  return null
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  if (
    typeof err === 'object' &&
    err !== null &&
    'message' in err &&
    typeof err.message === 'string'
  ) {
    return err.message
  }
  return String(err)
}

function getErrorDetails(err: unknown): string | null {
  if (
    typeof err === 'object' &&
    err !== null &&
    'details' in err &&
    typeof err.details === 'string'
  ) {
    return err.details
  }
  return null
}

function buildErrorInternalDebug(args: {
  err: unknown
  input?: Record<string, unknown>
}) {
  return {
    input: args.input,
    causeName: getErrorName(args.err) ?? undefined,
    causeMessage: getErrorMessage(args.err),
    stack: args.err instanceof Error ? args.err.stack : undefined,
  }
}

async function buildNearDirectPrepared(args: {
  assetId: string
  amountBase: bigint
  recipient: string
}): Promise<NearDirectPrepared> {
  const { buildNearDirectWithdrawalIntents } =
    await import('@/server/services/withdrawDirect')
  const prepared = await buildNearDirectWithdrawalIntents(args)
  return {
    ...prepared,
    intents: prepared.intents as Parameters<
      typeof buildSigningRequestsFromIntents
    >[0]['intents'],
  }
}

function mapNearDirectError(
  err: unknown,
  context: {
    assetId: string
    recipient: string
    amountBase: bigint
  },
): never {
  if (isAppError(err)) {
    throw err
  }

  const errorName = getErrorName(err)

  if (errorName === 'FeeExceedsAmountError') {
    throw createAppError({
      domain: 'WITHDRAW',
      reason: 'NEAR_DIRECT_STORAGE_FEE_EXCEEDS_AMOUNT',
      internalDebug: buildErrorInternalDebug({
        err,
        input: {
          mode: 'NEAR_DIRECT',
          assetId: context.assetId,
          amountBase: context.amountBase.toString(),
          recipient: context.recipient,
        },
      }),
    })
  }

  if (errorName === 'DestinationExplicitNearAccountDoesntExistError') {
    const accountId =
      typeof err === 'object' &&
      err !== null &&
      'accountId' in err &&
      typeof err.accountId === 'string'
        ? err.accountId
        : null
    const userMessage = accountId
      ? `Destination NEAR account does not exist: ${accountId}`
      : 'Destination NEAR account does not exist.'
    throw createAppError({
      domain: 'WITHDRAW',
      reason: 'RECIPIENT_INVALID',
      userMessage,
      debug: {
        fieldErrors: [
          createFieldError({
            field: 'recipient',
            reason: 'FIELD_INVALID',
            message: userMessage,
          }),
        ],
      },
      internalDebug: {
        ...buildErrorInternalDebug({
          err,
          input: {
            mode: 'NEAR_DIRECT',
            assetId: context.assetId,
            amountBase: context.amountBase.toString(),
            recipient: context.recipient,
          },
        }),
        input: {
          mode: 'NEAR_DIRECT',
          assetId: context.assetId,
          amountBase: context.amountBase.toString(),
          recipient: context.recipient,
          accountId: accountId ?? undefined,
        },
      },
    })
  }

  if (errorName === 'UnsupportedAssetIdError') {
    throw createAppError({
      domain: 'WITHDRAW',
      reason: 'DESTINATION_ASSET_UNSUPPORTED',
      userMessage: 'Selected asset is not supported for NEAR direct withdraw.',
      debug: {
        entityId: context.assetId,
      },
      internalDebug: buildErrorInternalDebug({
        err,
        input: {
          mode: 'NEAR_DIRECT',
          assetId: context.assetId,
          amountBase: context.amountBase.toString(),
          recipient: context.recipient,
        },
      }),
    })
  }

  if (errorName === 'InvalidDestinationAddressForWithdrawalError') {
    throw createAppError({
      domain: 'WITHDRAW',
      reason: 'RECIPIENT_INVALID',
      userMessage: 'Recipient must be a valid NEAR account ID.',
      debug: {
        fieldErrors: [
          createFieldError({
            field: 'recipient',
            reason: 'FIELD_INVALID',
            message: 'Recipient must be a valid NEAR account ID.',
          }),
        ],
      },
      internalDebug: buildErrorInternalDebug({
        err,
        input: {
          mode: 'NEAR_DIRECT',
          assetId: context.assetId,
          amountBase: context.amountBase.toString(),
          recipient: context.recipient,
        },
      }),
    })
  }

  if (errorName === 'MinWithdrawalAmountError') {
    throw createAppError({
      domain: 'WITHDRAW',
      reason: 'NEAR_DIRECT_MIN_AMOUNT',
      userMessage: 'Withdraw amount is below minimum required by bridge.',
      debug: {
        fieldErrors: [
          createFieldError({
            field: 'amount',
            reason: 'FIELD_INVALID',
            message: 'Withdraw amount is below minimum required by bridge.',
          }),
        ],
      },
      internalDebug: buildErrorInternalDebug({
        err,
        input: {
          mode: 'NEAR_DIRECT',
          assetId: context.assetId,
          amountBase: context.amountBase.toString(),
          recipient: context.recipient,
        },
      }),
    })
  }

  if (errorName === 'QuoteError') {
    const details = getErrorDetails(err)
    if (details === 'NO_QUOTE') {
      throw createAppError({
        domain: 'QUOTE',
        reason: 'ROUTE_AMOUNT_TOO_SMALL',
        userMessage:
          'No quote available for this withdraw amount. Try a larger amount.',
        debug: {
          fieldErrors: [
            createFieldError({
              field: 'amount',
              reason: 'FIELD_INVALID',
              message:
                'No quote available for this withdraw amount. Try a larger amount.',
            }),
          ],
        },
        internalDebug: {
          ...buildErrorInternalDebug({
            err,
            input: {
              mode: 'NEAR_DIRECT',
              assetId: context.assetId,
              amountBase: context.amountBase.toString(),
              recipient: context.recipient,
            },
          }),
          input: {
            mode: 'NEAR_DIRECT',
            assetId: context.assetId,
            amountBase: context.amountBase.toString(),
            recipient: context.recipient,
            details,
          },
        },
      })
    }

    throw createAppError({
      domain: 'QUOTE',
      reason: 'REQUEST_FAILED',
      userMessage:
        'Unable to quote withdrawal fee right now. Try a larger amount.',
      debug: {
        fieldErrors: [
          createFieldError({
            field: 'amount',
            reason: 'FIELD_INVALID',
            message:
              'Unable to quote withdrawal fee right now. Try a larger amount.',
          }),
        ],
      },
      internalDebug: {
        ...buildErrorInternalDebug({
          err,
          input: {
            mode: 'NEAR_DIRECT',
            assetId: context.assetId,
            amountBase: context.amountBase.toString(),
            recipient: context.recipient,
          },
        }),
        input: {
          mode: 'NEAR_DIRECT',
          assetId: context.assetId,
          amountBase: context.amountBase.toString(),
          recipient: context.recipient,
          details: details ?? undefined,
        },
      },
    })
  }

  const message = getErrorMessage(err)
  const isUpstreamError =
    /near rpc|fetch failed|network|timeout|timed out|socket/i.test(message)
  throw createAppError({
    domain: 'QUOTE',
    reason: isUpstreamError ? 'UPSTREAM_UNAVAILABLE' : 'REQUEST_FAILED',
    internalDebug: buildErrorInternalDebug({
      err,
      input: {
        mode: 'NEAR_DIRECT',
        assetId: context.assetId,
        amountBase: context.amountBase.toString(),
        recipient: context.recipient,
      },
    }),
  })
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

  const isNearDirect =
    resolvedDestinationChain === 'near' &&
    args.originAssetId.trim() === args.destinationAssetId.trim() &&
    isNearDirectWithdrawEnabled(args.destinationAssetId)
  const executionMode: WithdrawExecutionMode = isNearDirect
    ? 'NEAR_DIRECT'
    : 'ONECLICK'

  if (
    executionMode === 'ONECLICK' &&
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
    destinationToken,
    destinationChain: resolvedDestinationChain,
    executionMode,
  }
}

async function buildOneClickWithdrawQuote(args: {
  context: WithdrawContext
  slippageBps: number
}): Promise<{
  preview: WithdrawPreview
  swapLeg: ReturnType<typeof buildPendingSwapLeg>
}> {
  const { referral } = getOneClickDefaults()
  const deadline = getOneClickDeadlineIso()
  const appFees = getOneClickAppFees()

  const quoteRequest = buildExactInputQuoteRequest({
    dry: false,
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

  let quoteResponse: Awaited<ReturnType<typeof oneClickQuote>>
  try {
    quoteResponse = await oneClickQuote(quoteRequest)
  } catch (err) {
    throw buildOneClickQuoteAppError({
      err,
      context: 'EXIT',
      userMessage: normalizeQuoteErrorMessage(err),
      internalDebug: {
        mode: 'ONECLICK_WITHDRAW',
        originAssetId: args.context.originAssetId,
        destinationAssetId: args.context.destinationAssetId,
        destinationChain: args.context.destinationChain,
        recipient: args.context.recipient,
        amountBase: args.context.amountBase.toString(),
        quoteRequest,
      },
    })
  }

  const swapLeg = buildPendingSwapLeg({
    res: quoteResponse,
    destinationAssetId: args.context.destinationAssetId,
    fundingTokenId: args.context.originAssetId,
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
    originAssetId: args.context.originAssetId,
    destinationAssetId: args.context.destinationAssetId,
    destinationChain: args.context.destinationChain,
    executionMode: 'ONECLICK',
    quoteRequest,
  }

  return {
    preview,
    swapLeg,
  }
}

function buildNearDirectPreview(args: {
  context: WithdrawContext
  estimate: NearDirectWithdrawalEstimate
}): WithdrawPreview {
  if (args.estimate.amountOutBase <= 0n) {
    throw createAppError({
      domain: 'WITHDRAW',
      reason: 'NEAR_DIRECT_STORAGE_FEE_EXCEEDS_AMOUNT',
      internalDebug: {
        input: {
          mode: 'NEAR_DIRECT',
          assetId: args.context.destinationAssetId,
          amountBase: args.context.amountBase.toString(),
          amountOutBase: args.estimate.amountOutBase.toString(),
          feeAmountBase: args.estimate.feeAmountBase.toString(),
        },
      },
    })
  }

  const destinationDecimals = args.context.destinationToken.decimals
  const quoteRequest = {
    mode: 'NEAR_DIRECT',
    withdrawalParams: {
      assetId: args.estimate.withdrawalParams.assetId,
      amount: args.estimate.withdrawalParams.amount.toString(),
      destinationAddress: args.estimate.withdrawalParams.destinationAddress,
      feeInclusive: args.estimate.withdrawalParams.feeInclusive,
      route:
        args.estimate.withdrawalParams.routeConfig?.route ?? 'near_withdrawal',
    },
    feeEstimation: {
      amount: args.estimate.feeAmountBase.toString(),
    },
  } satisfies Record<string, unknown>

  return {
    correlationId: `near_direct:${crypto.randomUUID()}`,
    signature: '',
    deadline: getOneClickDeadlineIso(),
    amountIn: args.context.amountBase.toString(),
    amountInFormatted: formatBaseUnits(
      args.context.amountBase,
      args.context.originToken.decimals,
    ),
    amountOut: args.estimate.amountOutBase.toString(),
    amountOutFormatted: formatBaseUnits(
      args.estimate.amountOutBase,
      destinationDecimals,
    ),
    minAmountOut: formatBaseUnits(
      args.estimate.amountOutBase,
      destinationDecimals,
    ),
    timeEstimateSec: 0,
    originAssetId: args.context.originAssetId,
    destinationAssetId: args.context.destinationAssetId,
    destinationChain: 'near',
    executionMode: 'NEAR_DIRECT',
    feeAmount: args.estimate.feeAmountBase.toString(),
    feeAmountFormatted: formatBaseUnits(
      args.estimate.feeAmountBase,
      destinationDecimals,
    ),
    quoteRequest,
  }
}

export async function previewWithdraw(
  input: WithdrawPreviewInput,
): Promise<WithdrawPreview> {
  const context = await resolveWithdrawContext(input)

  if (context.executionMode === 'ONECLICK') {
    const { preview } = await buildOneClickWithdrawQuote({
      context,
      slippageBps: input.slippageBps,
    })
    return preview
  }

  let estimate: NearDirectWithdrawalEstimate
  try {
    const direct = await buildNearDirectPrepared({
      assetId: context.destinationAssetId,
      amountBase: context.amountBase,
      recipient: context.recipient,
    })
    estimate = direct
  } catch (err) {
    mapNearDirectError(err, {
      assetId: context.destinationAssetId,
      amountBase: context.amountBase,
      recipient: context.recipient,
    })
  }

  return buildNearDirectPreview({ context, estimate })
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

  if (context.executionMode === 'ONECLICK') {
    const { preview, swapLeg } = await buildOneClickWithdrawQuote({
      context,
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
        depositAddress: swapLeg.depositAddress,
        depositMemo: swapLeg.depositMemo,
      },
    }
  }

  let directPrepared: NearDirectPrepared
  try {
    directPrepared = await buildNearDirectPrepared({
      assetId: context.destinationAssetId,
      amountBase: context.amountBase,
      recipient: context.recipient,
    })
  } catch (err) {
    mapNearDirectError(err, {
      assetId: context.destinationAssetId,
      amountBase: context.amountBase,
      recipient: context.recipient,
    })
  }

  const preview = buildNearDirectPreview({
    context,
    estimate: directPrepared,
  })

  const signingRequests = buildSigningRequestsFromIntents({
    intents: directPrepared.intents,
    intentsAccountId: expectedIntentsAccountId,
    deadlineIso: preview.deadline,
    userChainType: input.userChainType,
  })

  return {
    preview,
    signingRequests,
    quoteHashes: [],
    statusKey: null,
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
