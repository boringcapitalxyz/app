import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('orders')
    .addColumn('id', 'uuid', (col) => col.primaryKey())
    .addColumn('bucket_id', 'text', (col) => col.notNull())
    .addColumn('created_at', 'timestamptz', (col) => col.notNull())
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull())
    .addColumn('status', 'text', (col) => col.notNull())
    .addColumn('intents_account_id', 'text', (col) => col.notNull())
    .addColumn('quote', 'jsonb', (col) => col.notNull())
    .addColumn('swap_legs', 'jsonb', (col) => col.notNull())
    .addColumn('deposit_tx_hash', 'text')
    .addColumn('deposit_submitted_at', 'timestamptz')
    .execute()

  await db.schema
    .createIndex('orders_created_at_idx')
    .on('orders')
    .column('created_at')
    .execute()

  await db.schema
    .createIndex('orders_account_created_at_idx')
    .on('orders')
    .columns(['intents_account_id', 'created_at'])
    .execute()
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('orders').execute()
}
