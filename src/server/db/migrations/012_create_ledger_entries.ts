import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('ledger_entries')
    .addColumn('event_type', 'text', (col) => col.notNull())
    .addColumn('event_id', 'uuid', (col) => col.notNull())
    .addColumn('user_id', 'text', (col) => col.notNull())
    .addColumn('intent_hash', 'text')
    .addColumn('token_id', 'text', (col) => col.notNull())
    .addColumn('delta_base', 'numeric', (col) => col.notNull())
    .addColumn('usd_value_signed', 'numeric')
    .addColumn('usd_value_abs', 'numeric')
    .addColumn('block_timestamp', 'timestamptz', (col) => col.notNull())
    .addColumn('tx_id', 'text', (col) => col.notNull())
    .addColumn('receipt_id', 'text', (col) => col.notNull())
    .addColumn('created_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addPrimaryKeyConstraint('ledger_entries_pkey', ['event_type', 'event_id'])
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE ledger_entries
      ADD CONSTRAINT ledger_entries_user_id_fkey
      FOREIGN KEY (user_id)
      REFERENCES users(id)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.schema
    .createIndex('ledger_entries_user_block_timestamp_idx')
    .on('ledger_entries')
    .columns(['user_id', 'block_timestamp'])
    .execute()

  await db.schema
    .createIndex('ledger_entries_user_token_id_idx')
    .on('ledger_entries')
    .columns(['user_id', 'token_id'])
    .execute()

  await db.schema
    .createIndex('ledger_entries_user_intent_hash_idx')
    .on('ledger_entries')
    .columns(['user_id', 'intent_hash'])
    .execute()

  await db.schema
    .createTable('verifier_sync_state')
    .addColumn('user_id', 'text', (col) => col.primaryKey())
    .addColumn('last_block_timestamp', 'timestamptz')
    .addColumn('last_event_id', 'uuid')
    .addColumn('updated_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE verifier_sync_state
      ADD CONSTRAINT verifier_sync_state_user_id_fkey
      FOREIGN KEY (user_id)
      REFERENCES users(id)
      ON DELETE CASCADE
    `.compile(db),
  )
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('verifier_sync_state').execute()
  await db.schema.dropTable('ledger_entries').execute()
}
