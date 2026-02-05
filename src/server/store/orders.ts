import type { Order, QuotePreview } from '@/shared/domain/types'
import { OrderSchema } from '@/shared/domain/types'

import { getAppDb } from '@/server/db/appDb'
import { getServerEnv } from '@/server/env'

function shouldUseInMemoryOrderStore(): boolean {
  // E2E runs should never depend on a real database.
  if (import.meta.env.MODE === 'e2e' || import.meta.env.MODE === 'e2e-mainnet')
    return true

  // If no DB is configured, keep using an in-memory store.
  const env = getServerEnv()
  return !env.APP_DATABASE_URL
}

const inMemoryOrdersById = new Map<string, Order>()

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

function encodeSwapLegs(legs: Order['swapLegs']): unknown {
  return legs.map((leg) => ({
    ...leg,
    updatedAt: leg.updatedAt ? toIso(leg.updatedAt) : undefined,
  }))
}

function decodeSwapLegs(raw: unknown): unknown {
  if (!Array.isArray(raw)) return raw
  return raw.map((leg) => {
    if (!leg || typeof leg !== 'object') return leg
    const obj = leg as Record<string, unknown>
    const updatedAt = obj.updatedAt
    return {
      ...obj,
      updatedAt:
        typeof updatedAt === 'string' ? parseDate(updatedAt) : updatedAt,
    }
  })
}

function rowToOrder(row: {
  id: string
  basket_id: string
  created_at: string
  updated_at: string
  status: string
  intents_account_id: string
  quote: unknown
  swap_legs: unknown
  deposit_tx_hash: string | null
  deposit_submitted_at: string | null
}): Order {
  return OrderSchema.parse({
    id: row.id,
    basketId: row.basket_id,
    createdAt: parseDate(row.created_at),
    updatedAt: parseDate(row.updated_at),
    status: row.status,
    quote: row.quote,
    intentsAccountId: row.intents_account_id,
    swapLegs: decodeSwapLegs(row.swap_legs),
    depositTxHash: row.deposit_tx_hash ?? undefined,
    depositSubmittedAt: row.deposit_submitted_at
      ? parseDate(row.deposit_submitted_at)
      : undefined,
  })
}

export async function createMockOrder(args: {
  basketId: string
  quote: QuotePreview
  intentsAccountId?: string
}): Promise<Order> {
  const now = new Date()
  const id = crypto.randomUUID()

  const order: Order = {
    id,
    basketId: args.basketId,
    createdAt: now,
    updatedAt: now,
    status: 'PENDING_DEPOSIT',
    quote: args.quote,
    intentsAccountId: args.intentsAccountId ?? 'demo.near',
    swapLegs: args.quote.legs.map((leg, idx) => ({
      destinationAssetId: leg.assetId,
      depositAddress: `intents:deposit:${id}:${idx}`,
      depositMemo: `bucket:${args.basketId}`,
      depositType: 'INTENTS',
      amountIn: leg.spendAmount,
      amountInFormatted: leg.spendAmount,
      minAmountOut: '0',
      amountOutFormatted: '0',
      status: 'PENDING_DEPOSIT',
    })),
  }

  return await upsertMockOrder(order)
}

export async function getMockOrder(
  orderId: string,
): Promise<Order | undefined> {
  if (shouldUseInMemoryOrderStore()) {
    return inMemoryOrdersById.get(orderId)
  }

  const db = getAppDb()
  const row = await db
    .selectFrom('orders')
    .selectAll()
    .where('id', '=', orderId)
    .executeTakeFirst()
  if (!row) return undefined
  return rowToOrder(row)
}

export async function listMockOrders(args?: {
  accountId?: string
  limit?: number
  statuses?: Array<Order['status']>
}): Promise<Array<Order>> {
  if (shouldUseInMemoryOrderStore()) {
    const limit = args?.limit ?? 100
    const accountId = args?.accountId
    const statuses = args?.statuses

    return Array.from(inMemoryOrdersById.values())
      .filter((o) => (accountId ? o.intentsAccountId === accountId : true))
      .filter((o) => (statuses?.length ? statuses.includes(o.status) : true))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit)
  }

  const db = getAppDb()
  const limit = args?.limit ?? 100

  let q = db.selectFrom('orders').selectAll()
  if (args?.accountId) {
    q = q.where('intents_account_id', '=', args.accountId)
  }
  if (args?.statuses?.length) {
    q = q.where('status', 'in', args.statuses)
  }

  const rows = await q.orderBy('created_at', 'desc').limit(limit).execute()
  return rows.map(rowToOrder)
}

export async function upsertMockOrder(order: Order): Promise<Order> {
  if (shouldUseInMemoryOrderStore()) {
    inMemoryOrdersById.set(order.id, order)
    return order
  }

  const db = getAppDb()

  const values = {
    id: order.id,
    basket_id: order.basketId,
    created_at: toIso(order.createdAt),
    updated_at: toIso(order.updatedAt),
    status: order.status,
    intents_account_id: order.intentsAccountId,
    quote: JSON.stringify(order.quote),
    swap_legs: JSON.stringify(encodeSwapLegs(order.swapLegs)),
    deposit_tx_hash: order.depositTxHash ?? null,
    deposit_submitted_at: order.depositSubmittedAt
      ? toIso(order.depositSubmittedAt)
      : null,
  }

  await db
    .insertInto('orders')
    .values(values)
    .onConflict((oc) => oc.column('id').doUpdateSet(values))
    .execute()

  return order
}

export async function submitMockDepositTx(args: {
  orderId: string
  txHash: string
}): Promise<Order | undefined> {
  const existing = await getMockOrder(args.orderId)
  if (!existing) return undefined

  const now = new Date()
  const next: Order = {
    ...existing,
    depositTxHash: args.txHash,
    depositSubmittedAt: now,
    status: 'PROCESSING',
    swapLegs: existing.swapLegs.map((leg) => ({
      ...leg,
      status: 'PROCESSING',
    })),
    updatedAt: now,
  }

  return await upsertMockOrder(next)
}

export async function pollMockOrderStatus(
  orderId: string,
): Promise<Order | undefined> {
  const existing = await getMockOrder(orderId)
  if (!existing) return undefined

  const now = new Date()
  const ageMs = now.getTime() - existing.createdAt.getTime()

  let status = existing.status
  if (status === 'PENDING_DEPOSIT' && ageMs > 60_000) {
    status = 'INCOMPLETE_DEPOSIT'
  }

  if (status === 'PROCESSING') {
    const start = existing.depositSubmittedAt ?? existing.updatedAt
    const processingMs = now.getTime() - start.getTime()
    if (processingMs > 15_000) {
      status = 'SUCCESS'
    }
  }

  if (status === existing.status) {
    return existing
  }

  const next: Order = {
    ...existing,
    status,
    swapLegs: existing.swapLegs.map((leg) => ({ ...leg, status })),
    updatedAt: now,
  }

  return await upsertMockOrder(next)
}

export async function clearMockOrdersForTests() {
  if (shouldUseInMemoryOrderStore()) {
    inMemoryOrdersById.clear()
    return
  }

  const db = getAppDb()
  await db.deleteFrom('orders').execute()
}
