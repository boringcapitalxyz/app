import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`
      ALTER TABLE buckets
      ADD CONSTRAINT buckets_owner_account_id_fkey
      FOREIGN KEY (owner_account_id)
      REFERENCES users(id)
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_orders
      ADD CONSTRAINT bucket_orders_intents_account_id_fkey
      FOREIGN KEY (intents_account_id)
      REFERENCES users(id)
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      CREATE INDEX IF NOT EXISTS buckets_owner_account_id_idx
      ON buckets (owner_account_id)
    `.compile(db),
  )
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`
      ALTER TABLE buckets
      DROP CONSTRAINT IF EXISTS buckets_owner_account_id_fkey
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_orders
      DROP CONSTRAINT IF EXISTS bucket_orders_intents_account_id_fkey
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      DROP INDEX IF EXISTS buckets_owner_account_id_idx
    `.compile(db),
  )
}
