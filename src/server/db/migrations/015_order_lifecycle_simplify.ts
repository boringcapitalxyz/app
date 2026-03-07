import { sql } from 'kysely'
import type { Kysely } from 'kysely'

const ACTIVE_ORDER_STATUSES = [
  'PENDING_DEPOSIT',
  'KNOWN_DEPOSIT_TX',
  'PROCESSING',
] as const

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`DROP INDEX IF EXISTS investments_pending_order_uidx`.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE investments
      DROP COLUMN IF EXISTS pending_order_id
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      DELETE FROM order_execution_drafts
      WHERE expires_at <= now()
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      DELETE FROM order_execution_drafts
      WHERE id IN (
        SELECT id
        FROM (
          SELECT
            id,
            row_number() OVER (
              PARTITION BY investment_id
              ORDER BY created_at DESC, id DESC
            ) AS row_num
          FROM order_execution_drafts
        ) ranked
        WHERE ranked.row_num > 1
      )
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      CREATE UNIQUE INDEX order_execution_drafts_investment_uidx
      ON order_execution_drafts (investment_id)
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      CREATE UNIQUE INDEX bucket_orders_active_investment_uidx
      ON bucket_orders (investment_id)
      WHERE status IN (${sql.join(ACTIVE_ORDER_STATUSES.map((value) => sql.lit(value)))})
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_orders
      DROP CONSTRAINT IF EXISTS bucket_orders_deposit_type_check
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_order_legs
      DROP CONSTRAINT IF EXISTS bucket_order_legs_deposit_type_check
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_orders
      DROP COLUMN IF EXISTS deposit_type
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_order_legs
      DROP COLUMN IF EXISTS deposit_type
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_order_legs
      RENAME COLUMN amount_out_formatted TO quoted_out_amount_formatted
    `.compile(db),
  )

  await db.schema
    .alterTable('bucket_order_legs')
    .addColumn('executed_out_amount', 'text')
    .addColumn('executed_out_amount_formatted', 'text')
    .execute()
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('bucket_order_legs')
    .dropColumn('executed_out_amount')
    .dropColumn('executed_out_amount_formatted')
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_order_legs
      RENAME COLUMN quoted_out_amount_formatted TO amount_out_formatted
    `.compile(db),
  )

  await db.schema
    .alterTable('bucket_orders')
    .addColumn('deposit_type', 'text', (col) =>
      col.notNull().defaultTo(sql`'INTENTS'`),
    )
    .execute()

  await db.schema
    .alterTable('bucket_order_legs')
    .addColumn('deposit_type', 'text', (col) =>
      col.notNull().defaultTo(sql`'INTENTS'`),
    )
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_orders
      ADD CONSTRAINT bucket_orders_deposit_type_check
      CHECK (deposit_type IN ('INTENTS', 'ORIGIN_CHAIN'))
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_order_legs
      ADD CONSTRAINT bucket_order_legs_deposit_type_check
      CHECK (deposit_type IN ('INTENTS', 'ORIGIN_CHAIN'))
    `.compile(db),
  )

  await db.executeQuery(
    sql`DROP INDEX IF EXISTS bucket_orders_active_investment_uidx`.compile(db),
  )

  await db.executeQuery(
    sql`DROP INDEX IF EXISTS order_execution_drafts_investment_uidx`.compile(
      db,
    ),
  )

  await db.schema
    .alterTable('investments')
    .addColumn('pending_order_id', 'uuid')
    .execute()

  await db.executeQuery(
    sql`
      CREATE UNIQUE INDEX investments_pending_order_uidx
      ON investments (pending_order_id)
      WHERE pending_order_id IS NOT NULL
    `.compile(db),
  )
}
