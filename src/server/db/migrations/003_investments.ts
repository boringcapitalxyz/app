import { sql } from 'kysely'
import type { Kysely } from 'kysely'

const INVESTMENT_STATUSES = ['OPEN', 'RUNNING', 'CLOSED'] as const

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('investments')
    .addColumn('id', 'uuid', (col) =>
      col.primaryKey().defaultTo(sql`gen_random_uuid()`),
    )
    .addColumn('intents_account_id', 'text', (col) => col.notNull())
    .addColumn('bucket_id', 'text', (col) => col.notNull())
    .addColumn('bucket_version', 'integer', (col) => col.notNull())
    .addColumn('status', 'text', (col) => col.notNull())
    .addColumn('created_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addColumn('updated_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addColumn('open_order_id', 'uuid')
    .addColumn('close_order_id', 'uuid')
    .addColumn('pending_order_id', 'uuid')
    .addColumn('open_at', 'timestamptz')
    .addColumn('close_at', 'timestamptz')
    .addColumn('open_intent_hash', 'text')
    .addColumn('close_intent_hash', 'text')
    .addColumn('open_tx_hash', 'text')
    .addColumn('close_tx_hash', 'text')
    .addColumn('open_block_height', 'bigint')
    .addColumn('close_block_height', 'bigint')
    .addColumn('open_block_timestamp', 'timestamptz')
    .addColumn('close_block_timestamp', 'timestamptz')
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE investments
      ADD CONSTRAINT investments_intents_account_id_fkey
      FOREIGN KEY (intents_account_id)
      REFERENCES users(id)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE investments
      ADD CONSTRAINT investments_bucket_id_fkey
      FOREIGN KEY (bucket_id)
      REFERENCES buckets(id)
      ON DELETE RESTRICT
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE investments
      ADD CONSTRAINT investments_bucket_version_fkey
      FOREIGN KEY (bucket_id, bucket_version)
      REFERENCES bucket_versions(bucket_id, version)
      ON DELETE RESTRICT
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE investments
      ADD CONSTRAINT investments_status_check
      CHECK (status IN (${sql.join(INVESTMENT_STATUSES.map((v) => sql.lit(v)))}))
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

  await db.executeQuery(
    sql`
      CREATE INDEX investments_user_created_idx
      ON investments (intents_account_id, created_at DESC)
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      CREATE INDEX investments_user_status_created_idx
      ON investments (intents_account_id, status, created_at DESC)
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      CREATE UNIQUE INDEX investments_open_order_uidx
      ON investments (open_order_id)
      WHERE open_order_id IS NOT NULL
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      CREATE UNIQUE INDEX investments_close_order_uidx
      ON investments (close_order_id)
      WHERE close_order_id IS NOT NULL
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      CREATE UNIQUE INDEX investments_pending_order_uidx
      ON investments (pending_order_id)
      WHERE pending_order_id IS NOT NULL
    `.compile(db),
  )
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`DROP INDEX IF EXISTS investments_pending_order_uidx`.compile(db),
  )
  await db.executeQuery(
    sql`DROP INDEX IF EXISTS investments_close_order_uidx`.compile(db),
  )
  await db.executeQuery(
    sql`DROP INDEX IF EXISTS investments_open_order_uidx`.compile(db),
  )
  await db.schema.dropTable('investments').execute()
}
