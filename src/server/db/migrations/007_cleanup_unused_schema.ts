import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  // Debug-only: raw quote request/response artifacts are not used by the app.
  await db.schema
    .dropTable('basket_order_leg_quote_artifacts')
    .ifExists()
    .execute()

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
