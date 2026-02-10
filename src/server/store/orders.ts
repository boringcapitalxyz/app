import { randomUUID } from 'node:crypto'

import type { Order } from '@/shared/domain/types'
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

type BasketOrderHeaderRow = {
  id: string
  basket_id: string
  basket_version: number
  created_at: string
  updated_at: string
  status: string
  intents_account_id: string
  kind: string
  exit_for_order_id: string | null
  funding_token_id: string
  spend_amount: string
  slippage_bps: number
  deposit_type: string
  disclaimer: string
  deposit_tx_hash: string | null
  deposit_submitted_at: string | null
}

type BasketOrderLegRow = {
  id: string
  order_id: string
  leg_index: number
  quote_asset_id: string
  destination_asset_id: string
  origin_asset_id: string
  weight_bps: number
  spend_amount: string
  spend_amount_usd: string | null
  estimated_out_amount: string | null
  estimated_out_amount_formatted: string | null
  estimated_out_amount_usd: string | null
  min_out_amount: string | null
  deposit_address: string
  deposit_memo: string | null
  deposit_type: string
  amount_in: string
  amount_in_formatted: string
  min_amount_out: string
  amount_out_formatted: string
  status: string
  updated_at: string | null
  correlation_id: string | null
  signature: string | null
  swap_details: unknown | null
}

function rowsToOrder(
  header: BasketOrderHeaderRow,
  legs: Array<BasketOrderLegRow>,
): Order {
  const sortedLegs = legs.slice().sort((a, b) => a.leg_index - b.leg_index)

  return OrderSchema.parse({
    id: header.id,
    basketId: header.basket_id,
    createdAt: parseDate(header.created_at),
    updatedAt: parseDate(header.updated_at),
    status: header.status,
    intentsAccountId: header.intents_account_id,
    quote: {
      basketId: header.basket_id,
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
  })
}

async function getLatestBasketVersion(basketId: string): Promise<number> {
  const db = getAppDb()
  const row = await db
    .selectFrom('basket_versions')
    .select(['version'])
    .where('basket_id', '=', basketId)
    .orderBy('version', 'desc')
    .executeTakeFirst()
  if (!row) throw new Error(`Unknown basket: ${basketId}`)
  return row.version
}

export async function getMockOrder(
  orderId: string,
): Promise<Order | undefined> {
  const db = getAppDb()

  const header = (await db
    .selectFrom('basket_orders')
    .selectAll()
    .where('id', '=', orderId)
    .executeTakeFirst()) as BasketOrderHeaderRow | undefined
  if (!header) return undefined

  const legs = (await db
    .selectFrom('basket_order_legs')
    .selectAll()
    .where('order_id', '=', orderId)
    .orderBy('leg_index', 'asc')
    .execute()) as Array<BasketOrderLegRow>

  return rowsToOrder(header, legs)
}

export async function listMockOrders(args?: {
  accountId?: string
  limit?: number
  statuses?: Array<Order['status']>
}): Promise<Array<Order>> {
  const db = getAppDb()
  const limit = args?.limit ?? 100

  let q = db.selectFrom('basket_orders').selectAll()
  if (args?.accountId) {
    q = q.where('intents_account_id', '=', args.accountId)
  }
  if (args?.statuses?.length) {
    q = q.where('status', 'in', args.statuses)
  }

  const headers = (await q
    .orderBy('created_at', 'desc')
    .limit(limit)
    .execute()) as Array<BasketOrderHeaderRow>

  if (headers.length === 0) return []

  const ids = headers.map((h) => h.id)
  const legs = (await db
    .selectFrom('basket_order_legs')
    .selectAll()
    .where('order_id', 'in', ids)
    .orderBy('order_id', 'asc')
    .orderBy('leg_index', 'asc')
    .execute()) as Array<BasketOrderLegRow>

  const legsByOrderId = new Map<string, Array<BasketOrderLegRow>>()
  for (const leg of legs) {
    const list = legsByOrderId.get(leg.order_id) ?? []
    list.push(leg)
    legsByOrderId.set(leg.order_id, list)
  }

  return headers.map((h) => rowsToOrder(h, legsByOrderId.get(h.id) ?? []))
}

export async function upsertMockOrder(order: Order): Promise<Order> {
  const db = getAppDb()

  const basketVersion = await getLatestBasketVersion(order.basketId)

  await db.transaction().execute(async (trx) => {
    // Keep FK integrity even if the caller hasn't gone through authRouter.login.
    const seenAt = toIso(order.updatedAt)
    await trx
      .insertInto('users')
      .values({ id: order.intentsAccountId, last_seen_at: seenAt })
      .onConflict((oc) => oc.column('id').doUpdateSet({ last_seen_at: seenAt }))
      .execute()

    const existing = (await trx
      .selectFrom('basket_orders')
      .select(['basket_version'])
      .where('id', '=', order.id)
      .executeTakeFirst()) as { basket_version: number } | undefined

    const headerValues = {
      id: order.id,
      basket_id: order.basketId,
      basket_version: existing?.basket_version ?? basketVersion,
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
    }

    if (!existing) {
      await trx.insertInto('basket_orders').values(headerValues).execute()
    } else {
      await trx
        .updateTable('basket_orders')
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
        })
        .where('id', '=', order.id)
        .execute()
    }

    const existingLegs = (await trx
      .selectFrom('basket_order_legs')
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
          .updateTable('basket_order_legs')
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
        await trx.insertInto('basket_order_legs').values(values).execute()
      }
    }

    if (keepIndices.length === 0) {
      await trx
        .deleteFrom('basket_order_legs')
        .where('order_id', '=', order.id)
        .execute()
    } else {
      await trx
        .deleteFrom('basket_order_legs')
        .where('order_id', '=', order.id)
        .where('leg_index', 'not in', keepIndices)
        .execute()
    }
  })

  return order
}

export async function clearMockOrdersForTests() {
  const db = getAppDb()
  await db.deleteFrom('basket_orders').execute()
}
