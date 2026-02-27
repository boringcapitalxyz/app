import type { Kysely } from 'kysely'

const INDEX_NAME = 'bucket_orders_account_status_updated_id_idx'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createIndex(INDEX_NAME)
    .on('bucket_orders')
    .columns(['intents_account_id', 'status', 'updated_at', 'id'])
    .execute()
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropIndex(INDEX_NAME).execute()
}
