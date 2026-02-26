import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`
      ALTER TABLE investments
      DROP CONSTRAINT IF EXISTS investments_status_shape_check
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE investments
      ADD CONSTRAINT investments_status_shape_check
      CHECK (
        (status = 'OPEN' AND open_order_id IS NULL AND close_order_id IS NULL)
        OR (status = 'RUNNING' AND open_order_id IS NOT NULL AND close_order_id IS NULL)
        OR (
          status = 'CLOSED'
          AND (
            (open_order_id IS NOT NULL AND close_order_id IS NOT NULL)
            OR (open_order_id IS NULL AND close_order_id IS NULL)
          )
        )
      )
    `.compile(db),
  )
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`
      ALTER TABLE investments
      DROP CONSTRAINT IF EXISTS investments_status_shape_check
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE investments
      ADD CONSTRAINT investments_status_shape_check
      CHECK (
        (status = 'OPEN' AND open_order_id IS NULL AND close_order_id IS NULL)
        OR (status = 'RUNNING' AND open_order_id IS NOT NULL AND close_order_id IS NULL)
        OR (status = 'CLOSED' AND open_order_id IS NOT NULL AND close_order_id IS NOT NULL)
      )
    `.compile(db),
  )
}
