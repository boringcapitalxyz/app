import { sql } from 'kysely'
import type { Kysely } from 'kysely'

const ORDER_KINDS = ['INVEST', 'EXIT', 'REBALANCE'] as const
const LEGACY_ORDER_KINDS = ['INVEST', 'EXIT'] as const

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`
      ALTER TABLE bucket_orders
      DROP CONSTRAINT IF EXISTS bucket_orders_kind_check
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_orders
      ADD CONSTRAINT bucket_orders_kind_check
      CHECK (kind IN (${sql.join(ORDER_KINDS.map((value) => sql.lit(value)))}))
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE order_execution_drafts
      DROP CONSTRAINT IF EXISTS order_execution_drafts_kind_check
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE order_execution_drafts
      ADD CONSTRAINT order_execution_drafts_kind_check
      CHECK (kind IN (${sql.join(ORDER_KINDS.map((value) => sql.lit(value)))}))
    `.compile(db),
  )
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`
      ALTER TABLE order_execution_drafts
      DROP CONSTRAINT IF EXISTS order_execution_drafts_kind_check
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE order_execution_drafts
      ADD CONSTRAINT order_execution_drafts_kind_check
      CHECK (
        kind IN (${sql.join(LEGACY_ORDER_KINDS.map((value) => sql.lit(value)))})
      )
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_orders
      DROP CONSTRAINT IF EXISTS bucket_orders_kind_check
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_orders
      ADD CONSTRAINT bucket_orders_kind_check
      CHECK (
        kind IN (${sql.join(LEGACY_ORDER_KINDS.map((value) => sql.lit(value)))})
      )
    `.compile(db),
  )
}
