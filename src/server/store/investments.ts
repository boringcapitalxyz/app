import { randomUUID } from 'node:crypto'

import type { InvestmentsTable } from '@/server/db/appDb'
import type {
  Investment,
  InvestmentComponentSnapshot,
  Order,
} from '@/shared/domain/types'
import {
  InvestmentComponentSnapshotSchema,
  InvestmentSchema,
} from '@/shared/domain/types'

import { getAppDb } from '@/server/db/appDb'
import {
  getCanonicalBucketComponentAssetIdMap,
  mergeDuplicateWeightedAssetComponents,
} from '@/server/services/componentAssetCanonicalization'

function parseDate(value: string): Date {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid date: ${value}`)
  }
  return date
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

function parseComponentsSnapshot(
  value: unknown,
): Array<InvestmentComponentSnapshot> | undefined {
  if (value === null || value === undefined) return undefined

  const parsedValue =
    typeof value === 'string'
      ? (() => {
          try {
            return JSON.parse(value)
          } catch {
            throw new Error('Invalid components_snapshot payload')
          }
        })()
      : value

  return InvestmentComponentSnapshotSchema.array().parse(parsedValue)
}

function collectSnapshotAssetIds(
  snapshots: Array<Array<InvestmentComponentSnapshot> | undefined>,
): Array<string> {
  const out: Array<string> = []
  for (const snapshot of snapshots) {
    if (!snapshot) continue
    for (const component of snapshot) {
      out.push(component.assetId)
    }
  }
  return out
}

function canonicalizeSnapshotWithMap(
  snapshot: Array<InvestmentComponentSnapshot> | undefined,
  canonicalByAssetId: Map<string, string>,
): Array<InvestmentComponentSnapshot> | undefined {
  if (!snapshot?.length) return snapshot

  return mergeDuplicateWeightedAssetComponents(
    snapshot.map((component) => ({
      ...component,
      assetId: canonicalByAssetId.get(component.assetId) ?? component.assetId,
    })),
  )
}

async function canonicalizeSnapshots(
  snapshots: Array<Array<InvestmentComponentSnapshot> | undefined>,
): Promise<Array<Array<InvestmentComponentSnapshot> | undefined>> {
  const assetIds = collectSnapshotAssetIds(snapshots)
  if (assetIds.length === 0) return snapshots

  const canonicalByAssetId =
    await getCanonicalBucketComponentAssetIdMap(assetIds)
  return snapshots.map((snapshot) =>
    canonicalizeSnapshotWithMap(snapshot, canonicalByAssetId),
  )
}

function rowToInvestment(row: InvestmentsTable): Investment {
  return InvestmentSchema.parse({
    id: row.id,
    intentsAccountId: row.intents_account_id,
    bucketId: row.bucket_id,
    bucketVersion: row.bucket_version,
    componentsSnapshot: parseComponentsSnapshot(row.components_snapshot),
    status: row.status,
    createdAt: parseDate(row.created_at),
    updatedAt: parseDate(row.updated_at),
    openOrderId: row.open_order_id ?? undefined,
    closeOrderId: row.close_order_id ?? undefined,
    pendingOrderId: row.pending_order_id ?? undefined,
    openAt: row.open_at ? parseDate(row.open_at) : undefined,
    closeAt: row.close_at ? parseDate(row.close_at) : undefined,
    openIntentHash: row.open_intent_hash ?? undefined,
    closeIntentHash: row.close_intent_hash ?? undefined,
    openTxHash: row.open_tx_hash ?? undefined,
    closeTxHash: row.close_tx_hash ?? undefined,
    openBlockHeight: parseOptionalInt(row.open_block_height),
    closeBlockHeight: parseOptionalInt(row.close_block_height),
    openBlockTimestamp: row.open_block_timestamp
      ? parseDate(row.open_block_timestamp)
      : undefined,
    closeBlockTimestamp: row.close_block_timestamp
      ? parseDate(row.close_block_timestamp)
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
  if (!row) {
    throw new Error(`Bucket not found: ${bucketId}`)
  }
  return row.version
}

export async function createInvestmentForBucket(args: {
  intentsAccountId: string
  bucketId: string
  bucketVersion?: number
  componentsSnapshot?: Array<InvestmentComponentSnapshot>
  id?: string
  now?: Date
}): Promise<Investment> {
  const db = getAppDb()
  const nowIso = (args.now ?? new Date()).toISOString()
  const id = args.id ?? randomUUID()
  const bucketVersion =
    args.bucketVersion ?? (await getLatestBucketVersion(args.bucketId))
  const [canonicalComponentsSnapshot] = await canonicalizeSnapshots([
    args.componentsSnapshot,
  ])

  const row = await db
    .insertInto('investments')
    .values({
      id,
      intents_account_id: args.intentsAccountId,
      bucket_id: args.bucketId,
      bucket_version: bucketVersion,
      components_snapshot: canonicalComponentsSnapshot
        ? JSON.stringify(canonicalComponentsSnapshot)
        : null,
      status: 'OPEN',
      created_at: nowIso,
      updated_at: nowIso,
    })
    .returningAll()
    .executeTakeFirstOrThrow()

  return rowToInvestment(row)
}

export async function getInvestmentById(
  investmentId: string,
): Promise<Investment | null> {
  const db = getAppDb()
  const row = await db
    .selectFrom('investments')
    .selectAll()
    .where('id', '=', investmentId)
    .executeTakeFirst()

  if (!row) return null

  const investment = rowToInvestment(row)
  const [canonicalSnapshot] = await canonicalizeSnapshots([
    investment.componentsSnapshot,
  ])
  return {
    ...investment,
    componentsSnapshot: canonicalSnapshot,
  }
}

export async function listInvestmentsByAccount(args: {
  intentsAccountId: string
  limit: number
}): Promise<Array<Investment>> {
  const db = getAppDb()

  const rows = await db
    .selectFrom('investments')
    .selectAll()
    .where('intents_account_id', '=', args.intentsAccountId)
    .orderBy('created_at', 'desc')
    .limit(args.limit)
    .execute()
  const investments = rows.map(rowToInvestment)
  const canonicalSnapshots = await canonicalizeSnapshots(
    investments.map((investment) => investment.componentsSnapshot),
  )

  return investments.map((investment, idx) => ({
    ...investment,
    componentsSnapshot: canonicalSnapshots[idx],
  }))
}

export async function listInvestmentsByIds(args: {
  investmentIds: Array<string>
}): Promise<Array<Investment>> {
  const investmentIds = Array.from(
    new Set(args.investmentIds.map((id) => id.trim()).filter(Boolean)),
  )
  if (investmentIds.length === 0) return []

  const db = getAppDb()
  const rows = await db
    .selectFrom('investments')
    .selectAll()
    .where('id', 'in', investmentIds)
    .orderBy('created_at', 'desc')
    .execute()

  const investments = rows.map(rowToInvestment)
  const canonicalSnapshots = await canonicalizeSnapshots(
    investments.map((investment) => investment.componentsSnapshot),
  )

  return investments.map((investment, idx) => ({
    ...investment,
    componentsSnapshot: canonicalSnapshots[idx],
  }))
}

export async function listInvestments(args?: {
  statuses?: Array<Investment['status']>
  limit?: number
}): Promise<Array<Investment>> {
  const db = getAppDb()

  let q = db.selectFrom('investments').selectAll()
  if (args?.statuses?.length) {
    q = q.where('status', 'in', args.statuses)
  }

  if (typeof args?.limit === 'number') {
    q = q.limit(args.limit)
  }

  const rows = await q.orderBy('created_at', 'desc').execute()
  const investments = rows.map(rowToInvestment)
  const canonicalSnapshots = await canonicalizeSnapshots(
    investments.map((investment) => investment.componentsSnapshot),
  )

  return investments.map((investment, idx) => ({
    ...investment,
    componentsSnapshot: canonicalSnapshots[idx],
  }))
}

export async function closeOpenInvestmentForOwner(args: {
  investmentId: string
  intentsAccountId: string
  now?: Date
}): Promise<boolean> {
  const db = getAppDb()
  const nowIso = (args.now ?? new Date()).toISOString()

  const updated = await db
    .updateTable('investments')
    .set({
      status: 'CLOSED',
      close_order_id: null,
      pending_order_id: null,
      close_at: nowIso,
      close_intent_hash: null,
      close_tx_hash: null,
      close_block_height: null,
      close_block_timestamp: null,
      updated_at: nowIso,
    })
    .where('id', '=', args.investmentId)
    .where('intents_account_id', '=', args.intentsAccountId)
    .where('status', '=', 'OPEN')
    .where('pending_order_id', 'is', null)
    .executeTakeFirst()

  return Boolean(updated.numUpdatedRows && updated.numUpdatedRows > 0n)
}

export async function setPendingOrder(args: {
  investmentId: string
  pendingOrderId: string
  expectedStatus: 'OPEN' | 'RUNNING'
  now?: Date
}): Promise<boolean> {
  const db = getAppDb()
  const nowIso = (args.now ?? new Date()).toISOString()

  const updated = await db
    .updateTable('investments')
    .set({
      pending_order_id: args.pendingOrderId,
      updated_at: nowIso,
    })
    .where('id', '=', args.investmentId)
    .where('status', '=', args.expectedStatus)
    .where('pending_order_id', 'is', null)
    .executeTakeFirst()

  return Boolean(updated.numUpdatedRows && updated.numUpdatedRows > 0n)
}

export async function clearPendingOrder(args: {
  investmentId: string
  pendingOrderId?: string
  now?: Date
}): Promise<void> {
  const db = getAppDb()
  const nowIso = (args.now ?? new Date()).toISOString()

  let q = db
    .updateTable('investments')
    .set({
      pending_order_id: null,
      updated_at: nowIso,
    })
    .where('id', '=', args.investmentId)

  if (args.pendingOrderId) {
    q = q.where('pending_order_id', '=', args.pendingOrderId)
  }

  await q.execute()
}

function resolveOrderSettledAt(order: Order): Date {
  return order.openSettledAt ?? order.updatedAt
}

export async function markRunningFromOrder(args: {
  investmentId: string
  order: Order
  now?: Date
}): Promise<void> {
  const db = getAppDb()
  const nowIso = (args.now ?? new Date()).toISOString()
  const settledAt = resolveOrderSettledAt(args.order)

  await db
    .updateTable('investments')
    .set({
      status: 'RUNNING',
      open_order_id: args.order.id,
      pending_order_id: null,
      open_at: settledAt.toISOString(),
      open_intent_hash: args.order.openIntentHash ?? null,
      open_tx_hash: args.order.openTxHash ?? null,
      open_block_height: args.order.openBlockHeight ?? null,
      open_block_timestamp: args.order.openBlockTimestamp
        ? args.order.openBlockTimestamp.toISOString()
        : null,
      updated_at: nowIso,
    })
    .where('id', '=', args.investmentId)
    .where('status', 'in', ['OPEN', 'RUNNING'])
    .where('close_order_id', 'is', null)
    .execute()
}

export async function markClosedFromOrder(args: {
  investmentId: string
  order: Order
  now?: Date
}): Promise<void> {
  const db = getAppDb()
  const nowIso = (args.now ?? new Date()).toISOString()
  const settledAt = resolveOrderSettledAt(args.order)

  const current = await db
    .selectFrom('investments')
    .select(['close_at'])
    .where('id', '=', args.investmentId)
    .executeTakeFirst()

  const currentCloseAt = current?.close_at ? parseDate(current.close_at) : null
  const shouldWriteCloseMeta =
    !currentCloseAt || settledAt.getTime() > currentCloseAt.getTime()

  if (!shouldWriteCloseMeta) {
    await clearPendingOrder({
      investmentId: args.investmentId,
      pendingOrderId: args.order.id,
      now: args.now,
    })
    return
  }

  await db
    .updateTable('investments')
    .set({
      status: 'CLOSED',
      close_order_id: args.order.id,
      pending_order_id: null,
      close_at: settledAt.toISOString(),
      close_intent_hash: args.order.openIntentHash ?? null,
      close_tx_hash: args.order.openTxHash ?? null,
      close_block_height: args.order.openBlockHeight ?? null,
      close_block_timestamp: args.order.openBlockTimestamp
        ? args.order.openBlockTimestamp.toISOString()
        : null,
      updated_at: nowIso,
    })
    .where('id', '=', args.investmentId)
    .execute()
}
