import { randomUUID } from 'node:crypto'
import { sql } from 'kysely'

import type {
  FeedActorChainType,
  Order,
  OrderStatus,
} from '@/shared/domain/types'
import type { BucketOrderLegsTable, BucketOrdersTable } from '@/server/db/appDb'
import { OrderSchema } from '@/shared/domain/types'

import { getAppDb } from '@/server/db/appDb'
import { getCanonicalBucketComponentAssetIdMap } from '@/server/services/componentAssetCanonicalization'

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
type ListOrdersArgs = {
  accountId?: string
  limit?: number
  statuses?: Array<Order['status']>
}
type ListActiveOrdersForStatusSyncArgs = {
  limit?: number
}

type ListOrdersUpdatedAfterForLedgerSyncArgs = {
  intentsAccountId: string
  status: Array<OrderStatus>
  updatedAfter?: Date | null
  updatedAfterId?: string | null
  limit: number
}
type ListSuccessOrderAccountIdsForLedgerCatchupArgs = {
  afterAccountId?: string | null
  limit: number
}

const MIN_UUID = '00000000-0000-0000-0000-000000000000'
const ACTIVE_ORDER_STATUSES: Array<OrderStatus> = [
  'PENDING_DEPOSIT',
  'KNOWN_DEPOSIT_TX',
  'PROCESSING',
]

export type OrderWithActorIdentity = {
  order: Order
  actorChainType: FeedActorChainType
  actorAddress: string
}

function normalizeFeedActorChainType(
  chainType: string | null | undefined,
): FeedActorChainType {
  if (
    chainType === 'evm' ||
    chainType === 'solana' ||
    chainType === 'near' ||
    chainType === 'webauthn'
  ) {
    return chainType
  }

  return 'unknown'
}

function canonicalizeAssetId(
  assetId: string,
  canonicalByAssetId: Map<string, string>,
): string {
  return canonicalByAssetId.get(assetId) ?? assetId
}

function collectOrderLegAssetIds(
  legs: Array<BucketOrderLegRow>,
): Array<string> {
  const out: Array<string> = []
  for (const leg of legs) {
    out.push(leg.quote_asset_id, leg.destination_asset_id, leg.origin_asset_id)
  }
  return out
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
      fundingTokenId: canonicalizeAssetId(
        order.quote.fundingTokenId,
        canonicalByAssetId,
      ),
      legs: order.quote.legs.map((leg) => ({
        ...leg,
        assetId: canonicalizeAssetId(leg.assetId, canonicalByAssetId),
      })),
    },
    swapLegs: order.swapLegs.map((leg) => ({
      ...leg,
      destinationAssetId: canonicalizeAssetId(
        leg.destinationAssetId,
        canonicalByAssetId,
      ),
      fundingTokenId: leg.fundingTokenId
        ? canonicalizeAssetId(leg.fundingTokenId, canonicalByAssetId)
        : undefined,
    })),
  }
}

function rowsToOrder(
  header: BucketOrderHeaderRow,
  legs: Array<BucketOrderLegRow>,
  canonicalByAssetId: Map<string, string>,
): Order {
  const sortedLegs = legs.slice().sort((a, b) => a.leg_index - b.leg_index)
  const canonicalFundingTokenId = canonicalizeAssetId(
    header.funding_token_id,
    canonicalByAssetId,
  )

  return OrderSchema.parse({
    id: header.id,
    investmentId: header.investment_id,
    bucketId: header.bucket_id,
    createdAt: parseDate(header.created_at),
    updatedAt: parseDate(header.updated_at),
    status: header.status,
    intentsAccountId: header.intents_account_id,
    quote: {
      bucketId: header.bucket_id,
      fundingTokenId: canonicalFundingTokenId,
      kind: header.kind,
      spendAmount: header.spend_amount,
      slippageBps: header.slippage_bps,
      legs: sortedLegs.map((l) => ({
        assetId: canonicalizeAssetId(l.quote_asset_id, canonicalByAssetId),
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
      destinationAssetId: canonicalizeAssetId(
        l.destination_asset_id,
        canonicalByAssetId,
      ),
      depositAddress: l.deposit_address,
      depositMemo: l.deposit_memo ?? undefined,
      fundingTokenId: canonicalizeAssetId(
        l.origin_asset_id,
        canonicalByAssetId,
      ),
      amountIn: l.amount_in,
      amountInFormatted: l.amount_in_formatted,
      minAmountOut: l.min_amount_out,
      quotedOutAmountFormatted: l.quoted_out_amount_formatted,
      executedOutAmount: l.executed_out_amount ?? undefined,
      executedOutAmountFormatted: l.executed_out_amount_formatted ?? undefined,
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
    openIntentHash: header.open_intent_hash ?? undefined,
    openTxHash: header.open_tx_hash ?? undefined,
    openBlockHeight: parseOptionalInt(header.open_block_height),
    openBlockTimestamp: header.open_block_timestamp
      ? parseDate(header.open_block_timestamp)
      : undefined,
  })
}

async function hydrateOrders(
  headers: Array<BucketOrderHeaderRow>,
): Promise<Array<Order>> {
  if (headers.length === 0) return []

  const db = getAppDb()
  const ids = headers.map((header) => header.id)

  const legs = (await db
    .selectFrom('bucket_order_legs')
    .selectAll()
    .where('order_id', 'in', ids)
    .orderBy('order_id', 'asc')
    .orderBy('leg_index', 'asc')
    .execute()) as Array<BucketOrderLegRow>

  const canonicalByAssetId = await getCanonicalBucketComponentAssetIdMap([
    ...headers.map((header) => header.funding_token_id),
    ...collectOrderLegAssetIds(legs),
  ])

  const legsByOrderId = new Map<string, Array<BucketOrderLegRow>>()
  for (const leg of legs) {
    const list = legsByOrderId.get(leg.order_id) ?? []
    list.push(leg)
    legsByOrderId.set(leg.order_id, list)
  }

  return headers.map((header) =>
    rowsToOrder(header, legsByOrderId.get(header.id) ?? [], canonicalByAssetId),
  )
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
  const canonicalByAssetId = await getCanonicalBucketComponentAssetIdMap([
    header.funding_token_id,
    ...collectOrderLegAssetIds(legs),
  ])

  return rowsToOrder(header, legs, canonicalByAssetId)
}

export async function listOrders(args?: ListOrdersArgs): Promise<Array<Order>> {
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

  return hydrateOrders(headers)
}

export async function listActiveOrdersForStatusSync(
  args?: ListActiveOrdersForStatusSyncArgs,
): Promise<Array<Order>> {
  const db = getAppDb()
  const limit = Math.max(1, Math.min(500, args?.limit ?? 200))

  const headers = (await db
    .selectFrom('bucket_orders')
    .selectAll()
    .where('status', 'in', ACTIVE_ORDER_STATUSES)
    .orderBy('updated_at', 'asc')
    .orderBy('id', 'asc')
    .limit(limit)
    .execute()) as Array<BucketOrderHeaderRow>

  return hydrateOrders(headers)
}

export async function getActiveOrderForInvestment(args: {
  investmentId: string
}): Promise<Order | undefined> {
  const db = getAppDb()

  const header = (await db
    .selectFrom('bucket_orders')
    .selectAll()
    .where('investment_id', '=', args.investmentId)
    .where('status', 'in', ACTIVE_ORDER_STATUSES)
    .orderBy('created_at', 'desc')
    .executeTakeFirst()) as BucketOrderHeaderRow | undefined

  if (!header) return undefined

  return (await hydrateOrders([header]))[0]
}

export async function listOrdersUpdatedAfterForLedgerSync(
  args: ListOrdersUpdatedAfterForLedgerSyncArgs,
): Promise<Array<Order>> {
  const db = getAppDb()
  const limit = Math.max(1, args.limit)

  let q = db
    .selectFrom('bucket_orders')
    .selectAll()
    .where('intents_account_id', '=', args.intentsAccountId)

  if (args.status.length > 0) {
    q = q.where('status', 'in', args.status)
  }

  if (args.updatedAfter) {
    const updatedAfterIso = args.updatedAfter.toISOString()
    const updatedAfterId = args.updatedAfterId ?? MIN_UUID
    q = q.where((eb) =>
      eb.or([
        eb('updated_at', '>', updatedAfterIso),
        eb.and([
          eb('updated_at', '=', updatedAfterIso),
          eb('id', '>', updatedAfterId),
        ]),
      ]),
    )
  }

  const headers = (await q
    .orderBy('updated_at', 'asc')
    .orderBy('id', 'asc')
    .limit(limit)
    .execute()) as Array<BucketOrderHeaderRow>

  return hydrateOrders(headers)
}

export async function listSuccessOrderAccountIdsForLedgerCatchup(
  args: ListSuccessOrderAccountIdsForLedgerCatchupArgs,
): Promise<Array<string>> {
  const db = getAppDb()
  const limit = Math.max(1, args.limit)

  let q = db
    .selectFrom('bucket_orders')
    .select('intents_account_id')
    .where('status', '=', 'SUCCESS')
    .distinct()

  if (args.afterAccountId) {
    q = q.where('intents_account_id', '>', args.afterAccountId)
  }

  const rows = await q
    .orderBy('intents_account_id', 'asc')
    .limit(limit)
    .execute()

  return rows.map((row) => row.intents_account_id)
}

export async function listOrdersWithActorIdentity(
  args?: ListOrdersArgs,
): Promise<Array<OrderWithActorIdentity>> {
  const db = getAppDb()
  const limit = args?.limit ?? 100

  let q = db
    .selectFrom('bucket_orders as bo')
    .leftJoin(
      (eb) =>
        eb
          .selectFrom(
            eb
              .selectFrom('user_identities as ui')
              .select([
                'ui.user_id',
                'ui.chain_type',
                'ui.address',
                sql<number>`row_number() over (partition by ui.user_id order by coalesce(ui.last_used_at, ui.created_at) desc, ui.created_at desc)`.as(
                  'identity_rank',
                ),
              ])
              .as('ranked_identities'),
          )
          .select([
            'ranked_identities.user_id',
            'ranked_identities.chain_type',
            'ranked_identities.address',
          ])
          .where('ranked_identities.identity_rank', '=', 1)
          .as('actor'),
      (join) => join.onRef('actor.user_id', '=', 'bo.intents_account_id'),
    )
    .selectAll('bo')
    .select([
      'actor.chain_type as actor_chain_type',
      'actor.address as actor_address',
    ])

  if (args?.accountId) {
    q = q.where('bo.intents_account_id', '=', args.accountId)
  }
  if (args?.statuses?.length) {
    q = q.where('bo.status', 'in', args.statuses)
  }

  const headers = await q
    .orderBy('bo.created_at', 'desc')
    .limit(limit)
    .execute()

  if (headers.length === 0) return []

  const ids = headers.map((h) => h.id)
  const legs = (await db
    .selectFrom('bucket_order_legs')
    .selectAll()
    .where('order_id', 'in', ids)
    .orderBy('order_id', 'asc')
    .orderBy('leg_index', 'asc')
    .execute()) as Array<BucketOrderLegRow>

  const canonicalByAssetId = await getCanonicalBucketComponentAssetIdMap([
    ...headers.map((header) => header.funding_token_id),
    ...collectOrderLegAssetIds(legs),
  ])

  const legsByOrderId = new Map<string, Array<BucketOrderLegRow>>()
  for (const leg of legs) {
    const list = legsByOrderId.get(leg.order_id) ?? []
    list.push(leg)
    legsByOrderId.set(leg.order_id, list)
  }

  return headers.map((header) => ({
    order: rowsToOrder(
      header as unknown as BucketOrderHeaderRow,
      legsByOrderId.get(header.id) ?? [],
      canonicalByAssetId,
    ),
    actorChainType: normalizeFeedActorChainType(header.actor_chain_type),
    actorAddress: header.actor_address ?? header.intents_account_id,
  }))
}

export async function upsertMockOrder(order: Order): Promise<Order> {
  const canonicalOrder = await canonicalizeOrderAssetIds(order)
  const db = getAppDb()

  await db.transaction().execute(async (trx) => {
    // Keep FK integrity even if the caller hasn't gone through authRouter.login.
    const seenAt = toIso(canonicalOrder.updatedAt)
    await trx
      .insertInto('users')
      .values({ id: canonicalOrder.intentsAccountId, last_seen_at: seenAt })
      .onConflict((oc) => oc.column('id').doUpdateSet({ last_seen_at: seenAt }))
      .execute()

    const investment = await trx
      .selectFrom('investments')
      .select(['bucket_id', 'bucket_version', 'intents_account_id'])
      .where('id', '=', canonicalOrder.investmentId)
      .executeTakeFirst()

    if (!investment) {
      throw new Error(`Unknown investment: ${canonicalOrder.investmentId}`)
    }

    if (investment.bucket_id !== canonicalOrder.bucketId) {
      throw new Error('Order bucket does not match investment bucket')
    }

    if (investment.intents_account_id !== canonicalOrder.intentsAccountId) {
      throw new Error('Order owner does not match investment owner')
    }

    const existing = (await trx
      .selectFrom('bucket_orders')
      .select(['id'])
      .where('id', '=', canonicalOrder.id)
      .executeTakeFirst()) as { id: string } | undefined

    const headerValues = {
      id: canonicalOrder.id,
      investment_id: canonicalOrder.investmentId,
      bucket_id: investment.bucket_id,
      bucket_version: investment.bucket_version,
      created_at: toIso(canonicalOrder.createdAt),
      updated_at: toIso(canonicalOrder.updatedAt),
      status: canonicalOrder.status,
      intents_account_id: canonicalOrder.intentsAccountId,
      kind: canonicalOrder.quote.kind,
      funding_token_id: canonicalOrder.quote.fundingTokenId,
      spend_amount: canonicalOrder.quote.spendAmount,
      slippage_bps: canonicalOrder.quote.slippageBps,
      disclaimer: canonicalOrder.quote.disclaimer,
      deposit_tx_hash: canonicalOrder.depositTxHash ?? null,
      deposit_submitted_at: canonicalOrder.depositSubmittedAt
        ? toIso(canonicalOrder.depositSubmittedAt)
        : null,
      open_settled_at: canonicalOrder.openSettledAt
        ? toIso(canonicalOrder.openSettledAt)
        : null,
      open_intent_hash: canonicalOrder.openIntentHash ?? null,
      open_tx_hash: canonicalOrder.openTxHash ?? null,
      open_block_height: canonicalOrder.openBlockHeight ?? null,
      open_block_timestamp: canonicalOrder.openBlockTimestamp
        ? toIso(canonicalOrder.openBlockTimestamp)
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
          funding_token_id: headerValues.funding_token_id,
          spend_amount: headerValues.spend_amount,
          slippage_bps: headerValues.slippage_bps,
          disclaimer: headerValues.disclaimer,
          deposit_tx_hash: headerValues.deposit_tx_hash,
          deposit_submitted_at: headerValues.deposit_submitted_at,
          open_settled_at: headerValues.open_settled_at,
          open_intent_hash: headerValues.open_intent_hash,
          open_tx_hash: headerValues.open_tx_hash,
          open_block_height: headerValues.open_block_height,
          open_block_timestamp: headerValues.open_block_timestamp,
        })
        .where('id', '=', canonicalOrder.id)
        .execute()
    }

    const existingLegs = (await trx
      .selectFrom('bucket_order_legs')
      .select(['id', 'leg_index'])
      .where('order_id', '=', canonicalOrder.id)
      .execute()) as Array<{ id: string; leg_index: number }>

    const existingLegIdByIndex = new Map(
      existingLegs.map((l) => [l.leg_index, l.id] as const),
    )

    const keepIndices: Array<number> = []

    for (const [idx, swapLeg] of canonicalOrder.swapLegs.entries()) {
      const quoteLeg = canonicalOrder.quote.legs.at(idx)
      if (!quoteLeg) {
        throw new Error(`Missing quote leg for swap leg index ${idx}`)
      }

      keepIndices.push(idx)

      const resolvedLegId = existingLegIdByIndex.get(idx) ?? randomUUID()

      const values = {
        id: resolvedLegId,
        order_id: canonicalOrder.id,
        leg_index: idx,
        quote_asset_id: quoteLeg.assetId,
        destination_asset_id: swapLeg.destinationAssetId,
        origin_asset_id:
          swapLeg.fundingTokenId ?? canonicalOrder.quote.fundingTokenId,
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
        amount_in: swapLeg.amountIn,
        amount_in_formatted: swapLeg.amountInFormatted,
        min_amount_out: swapLeg.minAmountOut,
        quoted_out_amount_formatted:
          swapLeg.quotedOutAmountFormatted ?? swapLeg.amountOutFormatted ?? '',
        executed_out_amount: swapLeg.executedOutAmount ?? null,
        executed_out_amount_formatted:
          swapLeg.executedOutAmountFormatted ?? null,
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
            amount_in: values.amount_in,
            amount_in_formatted: values.amount_in_formatted,
            min_amount_out: values.min_amount_out,
            quoted_out_amount_formatted: values.quoted_out_amount_formatted,
            executed_out_amount: values.executed_out_amount,
            executed_out_amount_formatted: values.executed_out_amount_formatted,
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
        .where('order_id', '=', canonicalOrder.id)
        .execute()
    } else {
      await trx
        .deleteFrom('bucket_order_legs')
        .where('order_id', '=', canonicalOrder.id)
        .where('leg_index', 'not in', keepIndices)
        .execute()
    }
  })

  return canonicalOrder
}

export async function clearMockOrdersForTests() {
  const db = getAppDb()
  await db.deleteFrom('bucket_orders').execute()
}
