import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('users')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('created_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addColumn('last_seen_at', 'timestamptz')
    .execute()

  // Seed the system user for the default basket owner.
  await db.executeQuery(
    sql`
      INSERT INTO users (id)
      VALUES ('system')
      ON CONFLICT (id) DO NOTHING
    `.compile(db),
  )

  // Backfill users referenced by existing baskets / orders.
  await db.executeQuery(
    sql`
      INSERT INTO users (id, last_seen_at)
      SELECT DISTINCT owner_account_id, now()
      FROM baskets
      WHERE owner_account_id IS NOT NULL
        AND owner_account_id <> ''
      ON CONFLICT (id) DO NOTHING
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      INSERT INTO users (id, last_seen_at)
      SELECT DISTINCT intents_account_id, now()
      FROM basket_orders
      WHERE intents_account_id IS NOT NULL
        AND intents_account_id <> ''
      ON CONFLICT (id) DO NOTHING
    `.compile(db),
  )
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('users').execute()
}
