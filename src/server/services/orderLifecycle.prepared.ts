import { randomUUID } from 'node:crypto'

import { TRPCError } from '@trpc/server'
import { z } from 'zod'

import type {
  CancelPreparedOrderInput,
  CancelPreparedOrderResult,
  FinalizePreparedOrderInput,
  OrderSigningRequest,
  PreparedOrderDraft,
  PreparedOrderKind,
} from './orderLifecycle.types'
import type { OneClickQuoteResponse } from '@/server/integrations/oneclick'
import type { Order, QuotePreview } from '@/shared/domain/types'
import { OrderSwapLegSchema, QuotePreviewSchema } from '@/shared/domain/types'
import { getAppDb } from '@/server/db/appDb'
import { appendOrderLegQuotes } from '@/server/services/orderLedger'
import { hydrateOrderDisplayMeta } from '@/server/services/orderLifecycle.shared'
import { getCanonicalBucketComponentAssetIdMap } from '@/server/services/componentAssetCanonicalization'
import { getMockOrder } from '@/server/store/orders'

const PREPARED_DRAFT_TTL_MS = 15 * 60 * 1000

const SIGNING_REQUEST_SCHEMA = z.discriminatedUnion('messageType', [
  z.object({
    legIndex: z.number().int().min(0),
    messageType: z.literal('ERC191'),
    message: z.string().min(1),
  }),
  z.object({
    legIndex: z.number().int().min(0),
    messageType: z.literal('SOLANA'),
    message: z.string().min(1),
  }),
  z.object({
    legIndex: z.number().int().min(0),
    messageType: z.literal('NEP413'),
    message: z.string().min(1),
    recipient: z.string().min(1),
    nonce: z.string().min(1),
  }),
  z.object({
    legIndex: z.number().int().min(0),
    messageType: z.literal('WEBAUTHN'),
    message: z.string().min(1),
    challenge: z.string().min(1),
    payload: z.string().min(1),
  }),
])

const PREPARED_DRAFT_PAYLOAD_SCHEMA = z.object({
  kind: z.enum(['INVEST', 'EXIT']),
  investmentId: z.string().min(1),
  intentsAccountId: z.string().min(1),
  expectedInvestmentStatus: z.enum(['OPEN', 'RUNNING']),
  requiredOpenOrderId: z.string().min(1).optional(),
  quotePreview: QuotePreviewSchema,
  swapLegs: z.array(OrderSwapLegSchema).min(1),
  signingRequests: z.array(SIGNING_REQUEST_SCHEMA).min(1),
  quoteRequests: z.array(z.record(z.string(), z.unknown())).min(1),
  quoteResponses: z.array(z.record(z.string(), z.unknown())).min(1),
})

type PreparedDraftPayload = z.infer<typeof PREPARED_DRAFT_PAYLOAD_SCHEMA>

export type LoadedPreparedOrderDraft = {
  draft: PreparedOrderDraft
  payload: PreparedDraftPayload
  isExpired: boolean
}

function isExpiredOrInvalidTimestamp(value: string, now: Date): boolean {
  const expiresAtMs = Date.parse(value)
  if (!Number.isFinite(expiresAtMs)) return true
  return expiresAtMs <= now.getTime()
}

function parsePayloadJson(raw: unknown): PreparedDraftPayload {
  const parsed =
    typeof raw === 'string'
      ? (() => {
          try {
            return JSON.parse(raw) as unknown
          } catch {
            throw new TRPCError({
              code: 'INTERNAL_SERVER_ERROR',
              message: 'Invalid prepared order draft payload.',
            })
          }
        })()
      : raw

  return PREPARED_DRAFT_PAYLOAD_SCHEMA.parse(parsed)
}

function toPreparedOrderDraft(args: {
  draftExecutionId: string
  expiresAt: string
  payload: PreparedDraftPayload
}): PreparedOrderDraft {
  return {
    draftExecutionId: args.draftExecutionId,
    signingRequests: args.payload.signingRequests.map((request) => ({
      ...request,
    })),
    quotePreview: {
      ...args.payload.quotePreview,
      legs: args.payload.quotePreview.legs.map((leg) => ({ ...leg })),
    },
    draftMeta: {
      kind: args.payload.kind,
      investmentId: args.payload.investmentId,
      intentsAccountId: args.payload.intentsAccountId,
    },
    expiresAt: args.expiresAt,
  }
}

function buildInvestmentConflictMessage(kind: PreparedOrderKind): string {
  if (kind === 'INVEST') {
    return 'Investment state changed or an order is already in progress. Please review again.'
  }
  return 'Investment state changed or an order is already in progress. Please refresh and try again.'
}

function buildPendingOrder(order: {
  id: string
  bucketId: string
  investmentId: string
  intentsAccountId: string
  quotePreview: QuotePreview
  swapLegs: Order['swapLegs']
  now: Date
}): Order {
  return {
    id: order.id,
    investmentId: order.investmentId,
    bucketId: order.bucketId,
    createdAt: order.now,
    updatedAt: order.now,
    status: 'PENDING_DEPOSIT',
    intentsAccountId: order.intentsAccountId,
    quote: {
      ...order.quotePreview,
      bucketId: order.bucketId,
      kind: order.quotePreview.kind,
      legs: order.quotePreview.legs.map((leg) => ({ ...leg })),
    },
    swapLegs: order.swapLegs.map((leg) => ({ ...leg })),
  }
}

async function canonicalizeOrderAssetIds(order: Order): Promise<Order> {
  const assetIds = [
    order.quote.fundingTokenId,
    ...order.quote.legs.map((leg) => leg.assetId),
    ...order.swapLegs.map((leg) => leg.destinationAssetId),
    ...order.swapLegs.map(
      (leg) => leg.fundingTokenId ?? order.quote.fundingTokenId,
    ),
  ]
  const canonicalByAssetId =
    await getCanonicalBucketComponentAssetIdMap(assetIds)

  return {
    ...order,
    quote: {
      ...order.quote,
      fundingTokenId:
        canonicalByAssetId.get(order.quote.fundingTokenId) ??
        order.quote.fundingTokenId,
      legs: order.quote.legs.map((leg) => ({
        ...leg,
        assetId: canonicalByAssetId.get(leg.assetId) ?? leg.assetId,
      })),
    },
    swapLegs: order.swapLegs.map((leg) => ({
      ...leg,
      destinationAssetId:
        canonicalByAssetId.get(leg.destinationAssetId) ??
        leg.destinationAssetId,
      fundingTokenId: leg.fundingTokenId
        ? (canonicalByAssetId.get(leg.fundingTokenId) ?? leg.fundingTokenId)
        : undefined,
    })),
  }
}

export function buildPreparedOrderDraft(args: {
  kind: PreparedOrderKind
  investmentId: string
  intentsAccountId: string
  expectedInvestmentStatus: 'OPEN' | 'RUNNING'
  requiredOpenOrderId?: string
  quotePreview: QuotePreview
  swapLegs: Order['swapLegs']
  signingRequests: Array<OrderSigningRequest>
  quoteRequests: Array<Record<string, unknown>>
  quoteResponses: Array<OneClickQuoteResponse>
  now?: Date
}): {
  draft: PreparedOrderDraft
  payload: PreparedDraftPayload
} {
  const now = args.now ?? new Date()
  const draftExecutionId = randomUUID()
  const expiresAt = new Date(now.getTime() + PREPARED_DRAFT_TTL_MS)

  const payload: PreparedDraftPayload = {
    kind: args.kind,
    investmentId: args.investmentId,
    intentsAccountId: args.intentsAccountId,
    expectedInvestmentStatus: args.expectedInvestmentStatus,
    requiredOpenOrderId: args.requiredOpenOrderId,
    quotePreview: {
      ...args.quotePreview,
      kind: args.kind,
      legs: args.quotePreview.legs.map((leg) => ({ ...leg })),
    },
    swapLegs: args.swapLegs.map((leg) => ({ ...leg })),
    signingRequests: args.signingRequests,
    quoteRequests: args.quoteRequests,
    quoteResponses: args.quoteResponses,
  }

  return {
    draft: {
      draftExecutionId,
      signingRequests: payload.signingRequests,
      quotePreview: payload.quotePreview,
      draftMeta: {
        kind: payload.kind,
        investmentId: payload.investmentId,
        intentsAccountId: payload.intentsAccountId,
      },
      expiresAt: expiresAt.toISOString(),
    },
    payload,
  }
}

export async function persistPreparedOrderDraft(args: {
  draftExecutionId: string
  expiresAt: string
  payload: PreparedDraftPayload
  now?: Date
}): Promise<void> {
  const db = getAppDb()
  const nowIso = (args.now ?? new Date()).toISOString()

  await db
    .deleteFrom('order_execution_drafts')
    .where('expires_at', '<=', nowIso)
    .execute()

  await db
    .insertInto('order_execution_drafts')
    .values({
      id: args.draftExecutionId,
      kind: args.payload.kind,
      investment_id: args.payload.investmentId,
      intents_account_id: args.payload.intentsAccountId,
      payload_json: JSON.stringify(args.payload),
      expires_at: args.expiresAt,
    })
    .execute()
}

export async function loadPreparedOrderDraftByExecutionId(args: {
  draftExecutionId: string
  now?: Date
}): Promise<LoadedPreparedOrderDraft | null> {
  const db = getAppDb()
  const now = args.now ?? new Date()

  const draftRow = await db
    .selectFrom('order_execution_drafts')
    .select(['id', 'payload_json', 'expires_at'])
    .where('id', '=', args.draftExecutionId)
    .executeTakeFirst()

  if (!draftRow) return null

  const payload = parsePayloadJson(draftRow.payload_json)

  return {
    draft: toPreparedOrderDraft({
      draftExecutionId: draftRow.id,
      expiresAt: draftRow.expires_at,
      payload,
    }),
    payload,
    isExpired: isExpiredOrInvalidTimestamp(draftRow.expires_at, now),
  }
}

export async function healStalePendingOrderReservation(args: {
  investmentId: string
  pendingOrderId: string
  now?: Date
}): Promise<boolean> {
  const db = getAppDb()
  const now = args.now ?? new Date()
  const nowIso = now.toISOString()

  const existingOrder = await db
    .selectFrom('bucket_orders')
    .select(['id'])
    .where('id', '=', args.pendingOrderId)
    .executeTakeFirst()
  if (existingOrder) return false

  const existingDraft = await db
    .selectFrom('order_execution_drafts')
    .select(['id', 'expires_at'])
    .where('id', '=', args.pendingOrderId)
    .executeTakeFirst()

  if (
    existingDraft &&
    !isExpiredOrInvalidTimestamp(existingDraft.expires_at, now)
  ) {
    return false
  }

  if (existingDraft) {
    await db
      .deleteFrom('order_execution_drafts')
      .where('id', '=', existingDraft.id)
      .execute()
  }

  const cleared = await db
    .updateTable('investments')
    .set({
      pending_order_id: null,
      updated_at: nowIso,
    })
    .where('id', '=', args.investmentId)
    .where('pending_order_id', '=', args.pendingOrderId)
    .executeTakeFirst()

  return Boolean(cleared.numUpdatedRows && cleared.numUpdatedRows > 0n)
}

export async function cancelPreparedOrder(
  input: CancelPreparedOrderInput,
  user: { intentsAccountId: string },
): Promise<CancelPreparedOrderResult> {
  const intentsAccountId = user.intentsAccountId
  const db = getAppDb()
  const nowIso = new Date().toISOString()

  const existingOrder = await db
    .selectFrom('bucket_orders')
    .select(['id', 'intents_account_id'])
    .where('id', '=', input.draftExecutionId)
    .executeTakeFirst()

  if (existingOrder) {
    if (existingOrder.intents_account_id !== intentsAccountId) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Connected wallet does not match the investment owner.',
      })
    }
    return {
      released: false,
      reason: 'already_finalized',
    }
  }

  return await db.transaction().execute(async (trx) => {
    const draftRow = await trx
      .selectFrom('order_execution_drafts')
      .select(['id', 'investment_id', 'intents_account_id'])
      .where('id', '=', input.draftExecutionId)
      .forUpdate()
      .executeTakeFirst()

    if (!draftRow) {
      return {
        released: false,
        reason: 'not_found_or_expired',
      } satisfies CancelPreparedOrderResult
    }

    if (draftRow.intents_account_id !== intentsAccountId) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Connected wallet does not match the investment owner.',
      })
    }

    await trx
      .deleteFrom('order_execution_drafts')
      .where('id', '=', draftRow.id)
      .execute()

    await trx
      .updateTable('investments')
      .set({
        pending_order_id: null,
        updated_at: nowIso,
      })
      .where('id', '=', draftRow.investment_id)
      .where('pending_order_id', '=', input.draftExecutionId)
      .execute()

    return {
      released: true,
      reason: 'released',
    } satisfies CancelPreparedOrderResult
  })
}

export async function finalizePreparedDraft(
  input: FinalizePreparedOrderInput,
  user: { intentsAccountId: string },
): Promise<Order> {
  const intentsAccountId = user.intentsAccountId

  const alreadyCreated = await getMockOrder(input.draftExecutionId)
  if (alreadyCreated) {
    if (alreadyCreated.intentsAccountId !== intentsAccountId) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Connected wallet does not match the investment owner.',
      })
    }
    return await hydrateOrderDisplayMeta(alreadyCreated)
  }

  const db = getAppDb()
  const now = new Date()
  const nowIso = now.toISOString()

  try {
    const order = await db.transaction().execute(async (trx) => {
      const draftRow = await trx
        .selectFrom('order_execution_drafts')
        .selectAll()
        .where('id', '=', input.draftExecutionId)
        .forUpdate()
        .executeTakeFirst()

      if (!draftRow) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Prepared order not found. Please review again.',
        })
      }

      if (isExpiredOrInvalidTimestamp(draftRow.expires_at, now)) {
        await trx
          .updateTable('investments')
          .set({
            pending_order_id: null,
            updated_at: nowIso,
          })
          .where('id', '=', draftRow.investment_id)
          .where('pending_order_id', '=', draftRow.id)
          .execute()

        await trx
          .deleteFrom('order_execution_drafts')
          .where('id', '=', draftRow.id)
          .execute()

        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message: 'Quote expired, please review again.',
        })
      }

      const payload = parsePayloadJson(draftRow.payload_json)

      if (
        draftRow.intents_account_id !== intentsAccountId ||
        payload.intentsAccountId !== intentsAccountId
      ) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Connected wallet does not match the investment owner.',
        })
      }

      const investment = await trx
        .selectFrom('investments')
        .select([
          'id',
          'bucket_id',
          'bucket_version',
          'status',
          'pending_order_id',
          'open_order_id',
          'intents_account_id',
        ])
        .where('id', '=', payload.investmentId)
        .forUpdate()
        .executeTakeFirst()

      if (!investment) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Investment not found',
        })
      }

      if (investment.intents_account_id !== intentsAccountId) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Connected wallet does not match the investment owner.',
        })
      }

      let currentPendingOrderId = investment.pending_order_id

      if (
        currentPendingOrderId !== null &&
        currentPendingOrderId !== input.draftExecutionId
      ) {
        const pendingOrder = await trx
          .selectFrom('bucket_orders')
          .select(['id'])
          .where('id', '=', currentPendingOrderId)
          .executeTakeFirst()

        if (!pendingOrder) {
          const pendingDraft = await trx
            .selectFrom('order_execution_drafts')
            .select(['id', 'expires_at'])
            .where('id', '=', currentPendingOrderId)
            .executeTakeFirst()

          const pendingIsStale =
            !pendingDraft ||
            isExpiredOrInvalidTimestamp(pendingDraft.expires_at, now)

          if (pendingIsStale) {
            if (pendingDraft) {
              await trx
                .deleteFrom('order_execution_drafts')
                .where('id', '=', pendingDraft.id)
                .execute()
            }

            await trx
              .updateTable('investments')
              .set({
                pending_order_id: null,
                updated_at: nowIso,
              })
              .where('id', '=', investment.id)
              .where('pending_order_id', '=', currentPendingOrderId)
              .execute()

            currentPendingOrderId = null
          }
        }
      }

      const hasConflictingPendingOrder =
        currentPendingOrderId !== null &&
        currentPendingOrderId !== input.draftExecutionId

      if (
        investment.status !== payload.expectedInvestmentStatus ||
        hasConflictingPendingOrder
      ) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: buildInvestmentConflictMessage(payload.kind),
        })
      }

      if (
        payload.kind === 'EXIT' &&
        payload.requiredOpenOrderId &&
        investment.open_order_id !== payload.requiredOpenOrderId
      ) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: buildInvestmentConflictMessage(payload.kind),
        })
      }

      if (payload.quotePreview.bucketId !== investment.bucket_id) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: buildInvestmentConflictMessage(payload.kind),
        })
      }

      const pendingOrder = await canonicalizeOrderAssetIds(
        buildPendingOrder({
          id: input.draftExecutionId,
          bucketId: investment.bucket_id,
          investmentId: payload.investmentId,
          intentsAccountId,
          quotePreview: payload.quotePreview,
          swapLegs: payload.swapLegs,
          now,
        }),
      )

      await trx
        .insertInto('users')
        .values({
          id: pendingOrder.intentsAccountId,
          last_seen_at: nowIso,
        })
        .onConflict((oc) =>
          oc.column('id').doUpdateSet({
            last_seen_at: nowIso,
          }),
        )
        .execute()

      await trx
        .insertInto('bucket_orders')
        .values({
          id: pendingOrder.id,
          investment_id: pendingOrder.investmentId,
          bucket_id: investment.bucket_id,
          bucket_version: investment.bucket_version,
          created_at: nowIso,
          updated_at: nowIso,
          status: pendingOrder.status,
          intents_account_id: pendingOrder.intentsAccountId,
          kind: pendingOrder.quote.kind,
          funding_token_id: pendingOrder.quote.fundingTokenId,
          spend_amount: pendingOrder.quote.spendAmount,
          slippage_bps: pendingOrder.quote.slippageBps,
          deposit_type: pendingOrder.swapLegs[0]?.depositType ?? 'INTENTS',
          disclaimer: pendingOrder.quote.disclaimer,
          deposit_tx_hash: null,
          deposit_submitted_at: null,
          open_settled_at: null,
          open_intent_hash: null,
          open_tx_hash: null,
          open_block_height: null,
          open_block_timestamp: null,
        })
        .execute()

      const legRows = pendingOrder.swapLegs.map((swapLeg, idx) => {
        const quoteLeg = pendingOrder.quote.legs.at(idx)
        if (!quoteLeg) {
          throw new TRPCError({
            code: 'INTERNAL_SERVER_ERROR',
            message: `Missing quote leg for swap leg index ${idx}`,
          })
        }

        return {
          id: randomUUID(),
          order_id: pendingOrder.id,
          leg_index: idx,
          quote_asset_id: quoteLeg.assetId,
          destination_asset_id: swapLeg.destinationAssetId,
          origin_asset_id:
            swapLeg.fundingTokenId ?? pendingOrder.quote.fundingTokenId,
          weight_bps: quoteLeg.weightBps,
          spend_amount: quoteLeg.spendAmount,
          spend_amount_usd: quoteLeg.spendAmountUsd ?? null,
          estimated_out_amount: quoteLeg.estimatedOutAmount ?? null,
          estimated_out_amount_formatted:
            quoteLeg.estimatedOutAmountFormatted ?? null,
          estimated_out_amount_usd: quoteLeg.estimatedOutAmountUsd ?? null,
          min_out_amount: quoteLeg.minOutAmount ?? null,
          deposit_address: swapLeg.depositAddress,
          deposit_memo: swapLeg.depositMemo ?? null,
          deposit_type: swapLeg.depositType,
          amount_in: swapLeg.amountIn,
          amount_in_formatted: swapLeg.amountInFormatted,
          min_amount_out: swapLeg.minAmountOut,
          amount_out_formatted: swapLeg.amountOutFormatted,
          status: swapLeg.status,
          updated_at: swapLeg.updatedAt
            ? swapLeg.updatedAt.toISOString()
            : null,
          correlation_id: swapLeg.correlationId ?? null,
          signature: swapLeg.signature ?? null,
          swap_details: swapLeg.swapDetails
            ? JSON.stringify(swapLeg.swapDetails)
            : null,
        }
      })

      await trx.insertInto('bucket_order_legs').values(legRows).execute()

      const pendingOrderUpdate = await trx
        .updateTable('investments')
        .set({
          pending_order_id: pendingOrder.id,
          updated_at: nowIso,
        })
        .where('id', '=', pendingOrder.investmentId)
        .where('status', '=', payload.expectedInvestmentStatus)
        .where((eb) =>
          eb.or([
            eb('pending_order_id', 'is', null),
            eb('pending_order_id', '=', pendingOrder.id),
          ]),
        )
        .executeTakeFirst()

      if (!pendingOrderUpdate.numUpdatedRows) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: buildInvestmentConflictMessage(payload.kind),
        })
      }

      await appendOrderLegQuotes({
        executor: trx,
        orderId: pendingOrder.id,
        quoteRequests: payload.quoteRequests,
        quoteResponses: payload.quoteResponses as Array<OneClickQuoteResponse>,
        isDryRun: false,
        quotedAt: now,
      })

      await trx
        .deleteFrom('order_execution_drafts')
        .where('id', '=', draftRow.id)
        .execute()

      return pendingOrder
    })

    return await hydrateOrderDisplayMeta(order)
  } catch (err) {
    if (err instanceof TRPCError && err.code === 'PRECONDITION_FAILED') {
      await db
        .deleteFrom('order_execution_drafts')
        .where('id', '=', input.draftExecutionId)
        .execute()

      await db
        .updateTable('investments')
        .set({
          pending_order_id: null,
          updated_at: nowIso,
        })
        .where('pending_order_id', '=', input.draftExecutionId)
        .execute()
    }

    const recovered = await getMockOrder(input.draftExecutionId)
    if (recovered && recovered.intentsAccountId === intentsAccountId) {
      return await hydrateOrderDisplayMeta(recovered)
    }
    throw err
  }
}
