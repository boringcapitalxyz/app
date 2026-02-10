import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`
      ALTER TABLE baskets
      ADD CONSTRAINT baskets_owner_account_id_fkey
      FOREIGN KEY (owner_account_id)
      REFERENCES users(id)
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE basket_orders
      ADD CONSTRAINT basket_orders_intents_account_id_fkey
      FOREIGN KEY (intents_account_id)
      REFERENCES users(id)
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      CREATE INDEX IF NOT EXISTS baskets_owner_account_id_idx
      ON baskets (owner_account_id)
    `.compile(db),
  )
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`
      ALTER TABLE baskets
      DROP CONSTRAINT IF EXISTS baskets_owner_account_id_fkey
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE basket_orders
      DROP CONSTRAINT IF EXISTS basket_orders_intents_account_id_fkey
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      DROP INDEX IF EXISTS baskets_owner_account_id_idx
    `.compile(db),
  )
}
