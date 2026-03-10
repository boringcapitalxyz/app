import { getAppDb } from '@/server/db/appDb'
import {
  LEDGER_SYNC_ORDER_STATUSES,
  syncOrderLedgerFromOrder,
} from '@/server/services/orderLedger'
import { listOrdersUpdatedAfterForLedgerSync } from '@/server/store/orders'

const MIN_SYNC_INTERVAL_MS = 30_000

type LedgerSyncState = {
  lastOrderUpdatedAt: Date | null
  lastOrderId: string | null
  lastSyncedAt: Date
}

type PortfolioLedgerSyncCursor = {
  lastOrderUpdatedAt: string | null
  lastOrderId: string | null
  lastSyncedAt: string | null
}

export type PortfolioLedgerSyncResult = {
  fetched: number
  inserted: number
  skipped: boolean
  cursor: PortfolioLedgerSyncCursor
}

function parseDateOrThrow(value: string, label: string): Date {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid ${label}: ${value}`)
  }
  return parsed
}

function toCursor(state: LedgerSyncState): PortfolioLedgerSyncCursor {
  return {
    lastOrderUpdatedAt: state.lastOrderUpdatedAt?.toISOString() ?? null,
    lastOrderId: state.lastOrderId,
    lastSyncedAt: state.lastSyncedAt.toISOString(),
  }
}

async function readSyncState(
  intentsAccountId: string,
): Promise<LedgerSyncState | null> {
  const db = getAppDb()
  const row = await db
    .selectFrom('v2_ledger_sync_state')
    .select(['last_order_updated_at', 'last_order_id', 'last_synced_at'])
    .where('user_id', '=', intentsAccountId)
    .executeTakeFirst()

  if (!row) return null

  return {
    lastOrderUpdatedAt: row.last_order_updated_at
      ? parseDateOrThrow(row.last_order_updated_at, 'last_order_updated_at')
      : null,
    lastOrderId: row.last_order_id,
    lastSyncedAt: parseDateOrThrow(row.last_synced_at, 'last_synced_at'),
  }
}

async function upsertSyncState(
  intentsAccountId: string,
  state: LedgerSyncState,
): Promise<void> {
  const db = getAppDb()
  await db
    .insertInto('v2_ledger_sync_state')
    .values({
      user_id: intentsAccountId,
      last_order_updated_at: state.lastOrderUpdatedAt?.toISOString() ?? null,
      last_order_id: state.lastOrderId,
      last_synced_at: state.lastSyncedAt.toISOString(),
    })
    .onConflict((oc) =>
      oc.column('user_id').doUpdateSet({
        last_order_updated_at: state.lastOrderUpdatedAt?.toISOString() ?? null,
        last_order_id: state.lastOrderId,
        last_synced_at: state.lastSyncedAt.toISOString(),
      }),
    )
    .execute()
}

async function doesUserExist(intentsAccountId: string): Promise<boolean> {
  const db = getAppDb()
  const row = await db
    .selectFrom('users')
    .select('id')
    .where('id', '=', intentsAccountId)
    .executeTakeFirst()
  return Boolean(row)
}

export async function syncPortfolioLedger(args: {
  intentsAccountId: string
  maxRows?: number
  skipRecentSyncCheck?: boolean
}): Promise<PortfolioLedgerSyncResult> {
  const limit = Math.max(1, Math.min(args.maxRows ?? 10_000, 50_000))
  const currentState = await readSyncState(args.intentsAccountId)
  const now = new Date()

  if (
    currentState &&
    !args.skipRecentSyncCheck &&
    now.getTime() - currentState.lastSyncedAt.getTime() < MIN_SYNC_INTERVAL_MS
  ) {
    return {
      fetched: 0,
      inserted: 0,
      skipped: true,
      cursor: toCursor(currentState),
    }
  }

  const orders = await listOrdersUpdatedAfterForLedgerSync({
    intentsAccountId: args.intentsAccountId,
    status: LEDGER_SYNC_ORDER_STATUSES,
    updatedAfter: currentState?.lastOrderUpdatedAt,
    updatedAfterId: currentState?.lastOrderId,
    limit,
  })

  let inserted = 0
  for (const order of orders) {
    inserted += await syncOrderLedgerFromOrder({ order })
  }

  let lastOrderUpdatedAt = currentState?.lastOrderUpdatedAt ?? null
  let lastOrderId = currentState?.lastOrderId ?? null
  if (orders.length > 0) {
    const lastProcessedOrder = orders[orders.length - 1]
    lastOrderUpdatedAt = lastProcessedOrder.updatedAt
    lastOrderId = lastProcessedOrder.id
  }

  const nextState: LedgerSyncState = {
    lastOrderUpdatedAt,
    lastOrderId,
    lastSyncedAt: now,
  }
  const shouldPersistSyncState =
    currentState !== null || (await doesUserExist(args.intentsAccountId))
  if (shouldPersistSyncState) {
    await upsertSyncState(args.intentsAccountId, nextState)
  }

  return {
    fetched: orders.length,
    inserted,
    skipped: false,
    cursor: toCursor(nextState),
  }
}
