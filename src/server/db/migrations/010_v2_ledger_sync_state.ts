import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('v2_ledger_sync_state')
    .addColumn('user_id', 'text', (col) => col.primaryKey())
    .addColumn('last_order_updated_at', 'timestamptz')
    .addColumn('last_order_id', 'uuid')
    .addColumn('last_synced_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE v2_ledger_sync_state
      ADD CONSTRAINT v2_ledger_sync_state_user_id_fkey
      FOREIGN KEY (user_id)
      REFERENCES users(id)
      ON DELETE CASCADE
    `.compile(db),
  )
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('v2_ledger_sync_state').execute()
}
