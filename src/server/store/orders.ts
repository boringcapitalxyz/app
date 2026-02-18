import { randomUUID } from 'node:crypto'

import type { Order } from '@/shared/domain/types'
import type { BucketOrderLegsTable, BucketOrdersTable } from '@/server/db/appDb'
import { OrderSchema } from '@/shared/domain/types'

import { getAppDb } from '@/server/db/appDb'

function toIso(d: Date): string {
  return d.toISOString()
}

function parseDate(value: string): Date {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid date: ${value}`)
  }
  return d
}

function parseJsonRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value) return undefined
  if (typeof value === 'object') return value as Record<string, unknown>
  if (typeof value !== 'string') return undefined

  try {
    const parsed = JSON.parse(value) as unknown
    if (!parsed || typeof parsed !== 'object') return undefined
    return parsed as Record<string, unknown>
  } catch {
    return undefined
  }
}

function parseOptionalInt(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.trunc(value)
  }
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed.length) return undefined
  const num = Number(trimmed)
  if (!Number.isFinite(num)) return undefined
  return Math.trunc(num)
}

type BucketOrderHeaderRow = BucketOrdersTable
type BucketOrderLegRow = BucketOrderLegsTable

function rowsToOrder(
  header: BucketOrderHeaderRow,
  legs: Array<BucketOrderLegRow>,
): Order {
  const sortedLegs = legs.slice().sort((a, b) => a.leg_index - b.leg_index)

  return OrderSchema.parse({
    id: header.id,
    bucketId: header.bucket_id,
    createdAt: parseDate(header.created_at),
    updatedAt: parseDate(header.updated_at),
    status: header.status,
    intentsAccountId: header.intents_account_id,
    quote: {
      bucketId: header.bucket_id,
      fundingTokenId: header.funding_token_id,
      kind: header.kind,
      exitForOrderId: header.exit_for_order_id ?? undefined,
      spendAmount: header.spend_amount,
      slippageBps: header.slippage_bps,
      legs: sortedLegs.map((l) => ({
        assetId: l.quote_asset_id,
        weightBps: l.weight_bps,
        spendAmount: l.spend_amount,
        spendAmountUsd: l.spend_amount_usd ?? undefined,
        estimatedOutAmount: l.estimated_out_amount ?? undefined,
        estimatedOutAmountFormatted:
          l.estimated_out_amount_formatted ?? undefined,
        estimatedOutAmountUsd: l.estimated_out_amount_usd ?? undefined,
        minOutAmount: l.min_out_amount ?? undefined,
      })),
      disclaimer: header.disclaimer,
    },
    swapLegs: sortedLegs.map((l) => ({
      destinationAssetId: l.destination_asset_id,
      depositAddress: l.deposit_address,
      depositMemo: l.deposit_memo ?? undefined,
      depositType: l.deposit_type,
      fundingTokenId: l.origin_asset_id,
      amountIn: l.amount_in,
      amountInFormatted: l.amount_in_formatted,
      minAmountOut: l.min_amount_out,
      amountOutFormatted: l.amount_out_formatted,
      status: l.status,
      updatedAt: l.updated_at ? parseDate(l.updated_at) : undefined,
      correlationId: l.correlation_id ?? undefined,
      signature: l.signature ?? undefined,
      swapDetails: parseJsonRecord(l.swap_details),
    })),
    depositTxHash: header.deposit_tx_hash ?? undefined,
    depositSubmittedAt: header.deposit_submitted_at
      ? parseDate(header.deposit_submitted_at)
      : undefined,
    openSettledAt: header.open_settled_at
      ? parseDate(header.open_settled_at)
      : undefined,
    closeSettledAt: header.close_settled_at
      ? parseDate(header.close_settled_at)
      : undefined,
    openIntentHash: header.open_intent_hash ?? undefined,
    closeIntentHash: header.close_intent_hash ?? undefined,
    openTxHash: header.open_tx_hash ?? undefined,
    closeTxHash: header.close_tx_hash ?? undefined,
    openBlockHeight: parseOptionalInt(header.open_block_height),
    closeBlockHeight: parseOptionalInt(header.close_block_height),
    openBlockTimestamp: header.open_block_timestamp
      ? parseDate(header.open_block_timestamp)
      : undefined,
    closeBlockTimestamp: header.close_block_timestamp
      ? parseDate(header.close_block_timestamp)
      : undefined,
  })
}

async function getLatestBucketVersion(bucketId: string): Promise<number> {
  const db = getAppDb()
  const row = await db
    .selectFrom('bucket_versions')
    .select(['version'])
    .where('bucket_id', '=', bucketId)
    .orderBy('version', 'desc')
    .executeTakeFirst()
  if (!row) throw new Error(`Unknown bucket: ${bucketId}`)
  return row.version
}

export async function getMockOrder(
  orderId: string,
): Promise<Order | undefined> {
  const db = getAppDb()

  const header = (await db
    .selectFrom('bucket_orders')
    .selectAll()
    .where('id', '=', orderId)
    .executeTakeFirst()) as BucketOrderHeaderRow | undefined
  if (!header) return undefined

  const legs = (await db
    .selectFrom('bucket_order_legs')
    .selectAll()
    .where('order_id', '=', orderId)
    .orderBy('leg_index', 'asc')
    .execute()) as Array<BucketOrderLegRow>

  return rowsToOrder(header, legs)
}

export async function listMockOrders(args?: {
  accountId?: string
  limit?: number
  statuses?: Array<Order['status']>
}): Promise<Array<Order>> {
  const db = getAppDb()
  const limit = args?.limit ?? 100

  let q = db.selectFrom('bucket_orders').selectAll()
  if (args?.accountId) {
    q = q.where('intents_account_id', '=', args.accountId)
  }
  if (args?.statuses?.length) {
    q = q.where('status', 'in', args.statuses)
  }

  const headers = (await q
    .orderBy('created_at', 'desc')
    .limit(limit)
    .execute()) as Array<BucketOrderHeaderRow>

  if (headers.length === 0) return []

  const ids = headers.map((h) => h.id)
  const legs = (await db
    .selectFrom('bucket_order_legs')
    .selectAll()
    .where('order_id', 'in', ids)
    .orderBy('order_id', 'asc')
    .orderBy('leg_index', 'asc')
    .execute()) as Array<BucketOrderLegRow>

  const legsByOrderId = new Map<string, Array<BucketOrderLegRow>>()
  for (const leg of legs) {
    const list = legsByOrderId.get(leg.order_id) ?? []
    list.push(leg)
    legsByOrderId.set(leg.order_id, list)
  }

  return headers.map((h) => rowsToOrder(h, legsByOrderId.get(h.id) ?? []))
}

export async function upsertMockOrder(order: Order): Promise<Order> {
  const db = getAppDb()

  const bucketVersion = await getLatestBucketVersion(order.bucketId)

  await db.transaction().execute(async (trx) => {
    // Keep FK integrity even if the caller hasn't gone through authRouter.login.
    const seenAt = toIso(order.updatedAt)
    await trx
      .insertInto('users')
      .values({ id: order.intentsAccountId, last_seen_at: seenAt })
      .onConflict((oc) => oc.column('id').doUpdateSet({ last_seen_at: seenAt }))
      .execute()

    const existing = (await trx
      .selectFrom('bucket_orders')
      .select(['bucket_version'])
      .where('id', '=', order.id)
      .executeTakeFirst()) as { bucket_version: number } | undefined

    const headerValues = {
      id: order.id,
      bucket_id: order.bucketId,
      bucket_version: existing?.bucket_version ?? bucketVersion,
      created_at: toIso(order.createdAt),
      updated_at: toIso(order.updatedAt),
      status: order.status,
      intents_account_id: order.intentsAccountId,
      kind: order.quote.kind,
      exit_for_order_id: order.quote.exitForOrderId ?? null,
      funding_token_id: order.quote.fundingTokenId,
      spend_amount: order.quote.spendAmount,
      slippage_bps: order.quote.slippageBps,
      deposit_type: order.swapLegs[0]?.depositType ?? 'INTENTS',
      disclaimer: order.quote.disclaimer,
      deposit_tx_hash: order.depositTxHash ?? null,
      deposit_submitted_at: order.depositSubmittedAt
        ? toIso(order.depositSubmittedAt)
        : null,
      open_settled_at: order.openSettledAt ? toIso(order.openSettledAt) : null,
      close_settled_at: order.closeSettledAt
        ? toIso(order.closeSettledAt)
        : null,
      open_intent_hash: order.openIntentHash ?? null,
      close_intent_hash: order.closeIntentHash ?? null,
      open_tx_hash: order.openTxHash ?? null,
      close_tx_hash: order.closeTxHash ?? null,
      open_block_height: order.openBlockHeight ?? null,
      close_block_height: order.closeBlockHeight ?? null,
      open_block_timestamp: order.openBlockTimestamp
        ? toIso(order.openBlockTimestamp)
        : null,
      close_block_timestamp: order.closeBlockTimestamp
        ? toIso(order.closeBlockTimestamp)
        : null,
    }

    if (!existing) {
      await trx.insertInto('bucket_orders').values(headerValues).execute()
    } else {
      await trx
        .updateTable('bucket_orders')
        .set({
          updated_at: headerValues.updated_at,
          status: headerValues.status,
          kind: headerValues.kind,
          exit_for_order_id: headerValues.exit_for_order_id,
          funding_token_id: headerValues.funding_token_id,
          spend_amount: headerValues.spend_amount,
          slippage_bps: headerValues.slippage_bps,
          deposit_type: headerValues.deposit_type,
          disclaimer: headerValues.disclaimer,
          deposit_tx_hash: headerValues.deposit_tx_hash,
          deposit_submitted_at: headerValues.deposit_submitted_at,
          open_settled_at: headerValues.open_settled_at,
          close_settled_at: headerValues.close_settled_at,
          open_intent_hash: headerValues.open_intent_hash,
          close_intent_hash: headerValues.close_intent_hash,
          open_tx_hash: headerValues.open_tx_hash,
          close_tx_hash: headerValues.close_tx_hash,
          open_block_height: headerValues.open_block_height,
          close_block_height: headerValues.close_block_height,
          open_block_timestamp: headerValues.open_block_timestamp,
          close_block_timestamp: headerValues.close_block_timestamp,
        })
        .where('id', '=', order.id)
        .execute()
    }

    const existingLegs = (await trx
      .selectFrom('bucket_order_legs')
      .select(['id', 'leg_index'])
      .where('order_id', '=', order.id)
      .execute()) as Array<{ id: string; leg_index: number }>

    const existingLegIdByIndex = new Map(
      existingLegs.map((l) => [l.leg_index, l.id] as const),
    )

    const keepIndices: Array<number> = []
    const legIdByIndex = new Map<number, string>()

    for (const [idx, swapLeg] of order.swapLegs.entries()) {
      const quoteLeg = order.quote.legs.at(idx)
      if (!quoteLeg) {
        throw new Error(`Missing quote leg for swap leg index ${idx}`)
      }

      keepIndices.push(idx)

      const resolvedLegId = existingLegIdByIndex.get(idx) ?? randomUUID()
      legIdByIndex.set(idx, resolvedLegId)

      const values = {
        id: resolvedLegId,
        order_id: order.id,
        leg_index: idx,
        quote_asset_id: quoteLeg.assetId,
        destination_asset_id: swapLeg.destinationAssetId,
        origin_asset_id: swapLeg.fundingTokenId ?? order.quote.fundingTokenId,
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
        updated_at: swapLeg.updatedAt ? toIso(swapLeg.updatedAt) : null,
        correlation_id: swapLeg.correlationId ?? null,
        signature: swapLeg.signature ?? null,
        swap_details: swapLeg.swapDetails
          ? JSON.stringify(swapLeg.swapDetails)
          : null,
      }

      if (existingLegIdByIndex.has(idx)) {
        await trx
          .updateTable('bucket_order_legs')
          .set({
            quote_asset_id: values.quote_asset_id,
            destination_asset_id: values.destination_asset_id,
            origin_asset_id: values.origin_asset_id,
            weight_bps: values.weight_bps,
            spend_amount: values.spend_amount,
            spend_amount_usd: values.spend_amount_usd,
            estimated_out_amount: values.estimated_out_amount,
            estimated_out_amount_formatted:
              values.estimated_out_amount_formatted,
            estimated_out_amount_usd: values.estimated_out_amount_usd,
            min_out_amount: values.min_out_amount,
            deposit_address: values.deposit_address,
            deposit_memo: values.deposit_memo,
            deposit_type: values.deposit_type,
            amount_in: values.amount_in,
            amount_in_formatted: values.amount_in_formatted,
            min_amount_out: values.min_amount_out,
            amount_out_formatted: values.amount_out_formatted,
            status: values.status,
            updated_at: values.updated_at,
            correlation_id: values.correlation_id,
            signature: values.signature,
            swap_details: values.swap_details,
          })
          .where('id', '=', resolvedLegId)
          .execute()
      } else {
        await trx.insertInto('bucket_order_legs').values(values).execute()
      }
    }

    if (keepIndices.length === 0) {
      await trx
        .deleteFrom('bucket_order_legs')
        .where('order_id', '=', order.id)
        .execute()
    } else {
      await trx
        .deleteFrom('bucket_order_legs')
        .where('order_id', '=', order.id)
        .where('leg_index', 'not in', keepIndices)
        .execute()
    }
  })

  return order
}

export async function clearMockOrdersForTests() {
  const db = getAppDb()
  await db.deleteFrom('bucket_orders').execute()
}
