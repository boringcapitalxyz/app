import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`
      ALTER TABLE basket_orders
      ADD COLUMN IF NOT EXISTS open_settled_at timestamptz,
      ADD COLUMN IF NOT EXISTS close_settled_at timestamptz,
      ADD COLUMN IF NOT EXISTS open_intent_hash text,
      ADD COLUMN IF NOT EXISTS close_intent_hash text,
      ADD COLUMN IF NOT EXISTS open_tx_hash text,
      ADD COLUMN IF NOT EXISTS close_tx_hash text,
      ADD COLUMN IF NOT EXISTS open_block_height integer,
      ADD COLUMN IF NOT EXISTS close_block_height integer,
      ADD COLUMN IF NOT EXISTS open_block_timestamp timestamptz,
      ADD COLUMN IF NOT EXISTS close_block_timestamp timestamptz
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      CREATE INDEX IF NOT EXISTS basket_orders_exit_success_created_idx
      ON basket_orders (exit_for_order_id, created_at DESC)
      WHERE kind = 'EXIT'
        AND status = 'SUCCESS'
        AND exit_for_order_id IS NOT NULL
    `.compile(db),
  )
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`
      DROP INDEX IF EXISTS basket_orders_exit_success_created_idx
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE basket_orders
      DROP COLUMN IF EXISTS close_block_timestamp,
      DROP COLUMN IF EXISTS open_block_timestamp,
      DROP COLUMN IF EXISTS close_block_height,
      DROP COLUMN IF EXISTS open_block_height,
      DROP COLUMN IF EXISTS close_tx_hash,
      DROP COLUMN IF EXISTS open_tx_hash,
      DROP COLUMN IF EXISTS close_intent_hash,
      DROP COLUMN IF EXISTS open_intent_hash,
      DROP COLUMN IF EXISTS close_settled_at,
      DROP COLUMN IF EXISTS open_settled_at
    `.compile(db),
  )
}
