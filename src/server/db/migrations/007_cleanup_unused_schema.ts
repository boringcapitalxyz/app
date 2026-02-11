import { randomUUID } from 'node:crypto'

import { sql } from 'kysely'
import type { Kysely } from 'kysely'

type LegacyOrderRow = {
  id: string
  basket_id: string
  created_at: Date
  updated_at: Date
  status: string
  intents_account_id: string
  quote: unknown
  swap_legs: unknown
  deposit_tx_hash: string | null
  deposit_submitted_at: Date | null
}

function mustGetString(obj: unknown, key: string): string {
  if (!obj || typeof obj !== 'object') {
    throw new Error(`Expected object for ${key}`)
  }
  const value = (obj as Record<string, unknown>)[key]
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Missing/invalid ${key}`)
  }
  return value
}

function getOptionalString(obj: unknown, key: string): string | undefined {
  if (!obj || typeof obj !== 'object') return undefined
  const value = (obj as Record<string, unknown>)[key]
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length ? trimmed : undefined
}

function mustGetNumber(obj: unknown, key: string): number {
  if (!obj || typeof obj !== 'object') {
    throw new Error(`Expected object for ${key}`)
  }
  const value = (obj as Record<string, unknown>)[key]
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Missing/invalid ${key}`)
  }
  return value
}

function mustGetArray(obj: unknown, key: string): Array<unknown> {
  if (!obj || typeof obj !== 'object') {
    throw new Error(`Expected object for ${key}`)
  }
  const value = (obj as Record<string, unknown>)[key]
  if (!Array.isArray(value)) {
    throw new Error(`Missing/invalid ${key}`)
  }
  return value
}

function isExitKind(kind: string): boolean {
  return kind.trim().toUpperCase() === 'EXIT'
}

function toJsonbString(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') {
    // If it's already a JSON-encoded string, keep it. Otherwise drop it.
    try {
      JSON.parse(value)
      return value
    } catch {
      return null
    }
  }
  return JSON.stringify(value)
}

export async function up(db: Kysely<unknown>): Promise<void> {
  // Debug-only: raw quote request/response artifacts are not used by the app.
  await db.schema
    .dropTable('basket_order_leg_quote_artifacts')
    .ifExists()
    .execute()

  // Backfill legacy `orders` (quote JSON + swap_legs JSON) into the normalized
  // `basket_orders` + `basket_order_legs` tables before dropping legacy tables.
  //
  // This keeps production history intact when upgrading from the pre-v0.9 schema.
  const legacyOrdersResult = await db.executeQuery(
    sql<LegacyOrderRow>`
      SELECT
        id,
        basket_id,
        created_at,
        updated_at,
        status,
        intents_account_id,
        quote,
        swap_legs,
        deposit_tx_hash,
        deposit_submitted_at
      FROM orders
    `.compile(db),
  )

  const legacyOrders = legacyOrdersResult.rows
  if (legacyOrders.length > 0) {
    // `swap_details` is added in a later migration, but legacy orders may already
    // contain it in their JSON; add the column early so we can preserve it.
    await db.executeQuery(
      sql`
        ALTER TABLE basket_order_legs
        ADD COLUMN IF NOT EXISTS swap_details jsonb
      `.compile(db),
    )

    const asAny = db as unknown as Kysely<any>

    // Insert INVEST-like orders first, then EXIT orders, so the self-FK on
    // `basket_orders.exit_for_order_id` can be satisfied.
    const invest = legacyOrders.filter((o) => {
      const kind = getOptionalString(o.quote, 'kind') ?? 'INVEST'
      return !isExitKind(kind)
    })
    const exit = legacyOrders.filter((o) => {
      const kind = getOptionalString(o.quote, 'kind') ?? 'INVEST'
      return isExitKind(kind)
    })

    const insertOne = async (o: LegacyOrderRow) => {
      const kind = getOptionalString(o.quote, 'kind') ?? 'INVEST'
      const quoteBasketId = getOptionalString(o.quote, 'basketId')
      if (quoteBasketId && quoteBasketId !== o.basket_id) {
        throw new Error(
          `Order ${o.id}: quote.basketId (${quoteBasketId}) != basket_id (${o.basket_id})`,
        )
      }

      const fundingTokenId = mustGetString(o.quote, 'fundingTokenId')
      const spendAmount = mustGetString(o.quote, 'spendAmount')
      const slippageBps = mustGetNumber(o.quote, 'slippageBps')
      const disclaimer = mustGetString(o.quote, 'disclaimer')
      const exitForOrderId = getOptionalString(o.quote, 'exitForOrderId')

      const quoteLegs = mustGetArray(o.quote, 'legs')
      if (quoteLegs.length === 0) {
        throw new Error(`Order ${o.id}: quote.legs is empty`)
      }

      const swapLegs = o.swap_legs
      if (!Array.isArray(swapLegs) || swapLegs.length === 0) {
        throw new Error(`Order ${o.id}: swap_legs is empty`)
      }

      if (swapLegs.length !== quoteLegs.length) {
        throw new Error(
          `Order ${o.id}: swap_legs length (${swapLegs.length}) != quote.legs length (${quoteLegs.length})`,
        )
      }

      const headerDepositType =
        getOptionalString(swapLegs[0], 'depositType') ?? 'INTENTS'

      await asAny
        .insertInto('basket_orders')
        .values({
          id: o.id,
          basket_id: o.basket_id,
          basket_version: 1,
          created_at: o.created_at,
          updated_at: o.updated_at,
          status: o.status,
          intents_account_id: o.intents_account_id,
          kind,
          exit_for_order_id: exitForOrderId ?? null,
          funding_token_id: fundingTokenId,
          spend_amount: spendAmount,
          slippage_bps: slippageBps,
          deposit_type: headerDepositType,
          disclaimer,
          deposit_tx_hash: o.deposit_tx_hash,
          deposit_submitted_at: o.deposit_submitted_at,
        })
        .onConflict((oc) => oc.column('id').doNothing())
        .execute()

      const legValues = quoteLegs.map((quoteLeg, idx) => {
        const swapLeg = swapLegs[idx]
        const swapDetailsValue =
          swapLeg && typeof swapLeg === 'object'
            ? (swapLeg as Record<string, unknown>)['swapDetails']
            : undefined

        return {
          id: randomUUID(),
          order_id: o.id,
          leg_index: idx,
          quote_asset_id: mustGetString(quoteLeg, 'assetId'),
          destination_asset_id: mustGetString(swapLeg, 'destinationAssetId'),
          origin_asset_id:
            getOptionalString(swapLeg, 'fundingTokenId') ?? fundingTokenId,
          weight_bps: mustGetNumber(quoteLeg, 'weightBps'),
          spend_amount: mustGetString(quoteLeg, 'spendAmount'),
          spend_amount_usd:
            getOptionalString(quoteLeg, 'spendAmountUsd') ?? null,
          estimated_out_amount:
            getOptionalString(quoteLeg, 'estimatedOutAmount') ?? null,
          estimated_out_amount_formatted:
            getOptionalString(quoteLeg, 'estimatedOutAmountFormatted') ?? null,
          estimated_out_amount_usd:
            getOptionalString(quoteLeg, 'estimatedOutAmountUsd') ?? null,
          min_out_amount: getOptionalString(quoteLeg, 'minOutAmount') ?? null,
          deposit_address: mustGetString(swapLeg, 'depositAddress'),
          deposit_memo: getOptionalString(swapLeg, 'depositMemo') ?? null,
          deposit_type:
            getOptionalString(swapLeg, 'depositType') ?? headerDepositType,
          amount_in: mustGetString(swapLeg, 'amountIn'),
          amount_in_formatted: mustGetString(swapLeg, 'amountInFormatted'),
          min_amount_out: mustGetString(swapLeg, 'minAmountOut'),
          amount_out_formatted: mustGetString(swapLeg, 'amountOutFormatted'),
          status: mustGetString(swapLeg, 'status'),
          updated_at: getOptionalString(swapLeg, 'updatedAt') ?? null,
          correlation_id: getOptionalString(swapLeg, 'correlationId') ?? null,
          signature: getOptionalString(swapLeg, 'signature') ?? null,
          swap_details: toJsonbString(swapDetailsValue),
        }
      })

      await asAny
        .insertInto('basket_order_legs')
        .values(legValues)
        .onConflict((oc) => oc.columns(['order_id', 'leg_index']).doNothing())
        .execute()
    }

    await Promise.all(invest.map((o) => insertOne(o)))
    await Promise.all(exit.map((o) => insertOne(o)))
  }

  // Legacy tables (pre-version baskets / pre-basket_orders orders).
  await db.schema.dropTable('orders').ifExists().execute()
  await db.schema.dropTable('basket_components').ifExists().execute()

  // `baskets` is now a base table (identity/ownership) only; the rest lives in
  // `basket_versions` + children.
  await db.executeQuery(
    sql`
      ALTER TABLE baskets
        DROP COLUMN IF EXISTS name,
        DROP COLUMN IF EXISTS description,
        DROP COLUMN IF EXISTS risk_tag,
        DROP COLUMN IF EXISTS benchmark_ids,
        DROP COLUMN IF EXISTS compare_days,
        DROP COLUMN IF EXISTS default_funding_token_id,
        DROP COLUMN IF EXISTS default_spend_amount,
        DROP COLUMN IF EXISTS default_slippage_bps
    `.compile(db),
  )
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // Re-add legacy basket columns (best-effort; does not re-seed values).
  await db.executeQuery(
    sql`
      ALTER TABLE baskets
        ADD COLUMN IF NOT EXISTS name text NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS risk_tag text NOT NULL DEFAULT 'unknown',
        ADD COLUMN IF NOT EXISTS benchmark_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS compare_days integer NOT NULL DEFAULT 365,
        ADD COLUMN IF NOT EXISTS default_funding_token_id text,
        ADD COLUMN IF NOT EXISTS default_spend_amount text NOT NULL DEFAULT '0',
        ADD COLUMN IF NOT EXISTS default_slippage_bps integer NOT NULL DEFAULT 50
    `.compile(db),
  )

  await db.schema
    .createTable('basket_components')
    .addColumn('basket_id', 'text', (col) =>
      col.notNull().references('baskets.id').onDelete('cascade'),
    )
    .addColumn('asset_id', 'text', (col) => col.notNull())
    .addColumn('weight_bps', 'integer', (col) => col.notNull())
    .addColumn('sort_order', 'integer', (col) => col.notNull())
    .addPrimaryKeyConstraint('basket_components_pkey', [
      'basket_id',
      'asset_id',
    ])
    .execute()

  await db.schema
    .createIndex('basket_components_basket_id_idx')
    .on('basket_components')
    .column('basket_id')
    .execute()

  await db.schema
    .createTable('orders')
    .addColumn('id', 'uuid', (col) => col.primaryKey())
    .addColumn('basket_id', 'text', (col) => col.notNull())
    .addColumn('created_at', 'timestamptz', (col) => col.notNull())
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull())
    .addColumn('status', 'text', (col) => col.notNull())
    .addColumn('intents_account_id', 'text', (col) => col.notNull())
    .addColumn('quote', 'jsonb', (col) => col.notNull())
    .addColumn('swap_legs', 'jsonb', (col) => col.notNull())
    .addColumn('deposit_tx_hash', 'text')
    .addColumn('deposit_submitted_at', 'timestamptz')
    .execute()

  await db.schema
    .createIndex('orders_created_at_idx')
    .on('orders')
    .column('created_at')
    .execute()
  await db.schema
    .createIndex('orders_account_created_at_idx')
    .on('orders')
    .columns(['intents_account_id', 'created_at'])
    .execute()

  // Debug-only table for raw quote artifacts.
  await db.schema
    .createTable('basket_order_leg_quote_artifacts')
    .addColumn('leg_id', 'uuid', (col) => col.primaryKey())
    .addColumn('oneclick_quote_request', 'jsonb', (col) => col.notNull())
    .addColumn('oneclick_quote_response', 'jsonb', (col) => col.notNull())
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE basket_order_leg_quote_artifacts
      ADD CONSTRAINT basket_order_leg_quote_artifacts_leg_id_fkey
      FOREIGN KEY (leg_id)
      REFERENCES basket_order_legs(id)
      ON DELETE CASCADE
    `.compile(db),
  )
}
