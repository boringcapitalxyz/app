import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`
      ALTER TABLE bucket_order_legs
      ADD COLUMN IF NOT EXISTS swap_details jsonb
    `.compile(db),
  )
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`
      ALTER TABLE bucket_order_legs
      DROP COLUMN IF EXISTS swap_details
    `.compile(db),
  )
}
