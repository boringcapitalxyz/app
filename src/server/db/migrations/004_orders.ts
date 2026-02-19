import { sql } from 'kysely'
import type { Kysely } from 'kysely'

const ORDER_STATUSES = [
  'KNOWN_DEPOSIT_TX',
  'PENDING_DEPOSIT',
  'PROCESSING',
  'SUCCESS',
  'INCOMPLETE_DEPOSIT',
  'REFUNDED',
  'FAILED',
] as const

const ORDER_KINDS = ['INVEST', 'EXIT'] as const
const DEPOSIT_TYPES = ['INTENTS', 'ORIGIN_CHAIN'] as const

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('bucket_orders')
    .addColumn('id', 'uuid', (col) => col.primaryKey())
    .addColumn('investment_id', 'uuid', (col) => col.notNull())
    .addColumn('bucket_id', 'text', (col) => col.notNull())
    .addColumn('bucket_version', 'integer', (col) => col.notNull())
    .addColumn('created_at', 'timestamptz', (col) => col.notNull())
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull())
    .addColumn('status', 'text', (col) => col.notNull())
    .addColumn('intents_account_id', 'text', (col) => col.notNull())
    .addColumn('kind', 'text', (col) => col.notNull())
    .addColumn('funding_token_id', 'text', (col) => col.notNull())
    .addColumn('spend_amount', 'text', (col) => col.notNull())
    .addColumn('slippage_bps', 'integer', (col) => col.notNull())
    .addColumn('deposit_type', 'text', (col) => col.notNull())
    .addColumn('disclaimer', 'text', (col) => col.notNull())
    .addColumn('deposit_tx_hash', 'text')
    .addColumn('deposit_submitted_at', 'timestamptz')
    .addColumn('open_settled_at', 'timestamptz')
    .addColumn('open_intent_hash', 'text')
    .addColumn('open_tx_hash', 'text')
    .addColumn('open_block_height', 'bigint')
    .addColumn('open_block_timestamp', 'timestamptz')
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_orders
      ADD CONSTRAINT bucket_orders_investment_id_fkey
      FOREIGN KEY (investment_id)
      REFERENCES investments(id)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_orders
      ADD CONSTRAINT bucket_orders_bucket_version_fkey
      FOREIGN KEY (bucket_id, bucket_version)
      REFERENCES bucket_versions(bucket_id, version)
      ON DELETE RESTRICT
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_orders
      ADD CONSTRAINT bucket_orders_intents_account_id_fkey
      FOREIGN KEY (intents_account_id)
      REFERENCES users(id)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_orders
      ADD CONSTRAINT bucket_orders_status_check
      CHECK (status IN (${sql.join(ORDER_STATUSES.map((v) => sql.lit(v)))}))
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_orders
      ADD CONSTRAINT bucket_orders_kind_check
      CHECK (kind IN (${sql.join(ORDER_KINDS.map((v) => sql.lit(v)))}))
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_orders
      ADD CONSTRAINT bucket_orders_deposit_type_check
      CHECK (deposit_type IN (${sql.join(DEPOSIT_TYPES.map((v) => sql.lit(v)))}))
    `.compile(db),
  )

  await db.schema
    .createIndex('bucket_orders_account_created_at_idx')
    .on('bucket_orders')
    .columns(['intents_account_id', 'created_at'])
    .execute()

  await db.schema
    .createIndex('bucket_orders_investment_created_at_idx')
    .on('bucket_orders')
    .columns(['investment_id', 'created_at'])
    .execute()

  await db.schema
    .createIndex('bucket_orders_bucket_id_created_at_idx')
    .on('bucket_orders')
    .columns(['bucket_id', 'created_at'])
    .execute()

  await db.schema
    .createTable('bucket_order_legs')
    .addColumn('id', 'uuid', (col) => col.primaryKey())
    .addColumn('order_id', 'uuid', (col) => col.notNull())
    .addColumn('leg_index', 'integer', (col) => col.notNull())
    .addColumn('quote_asset_id', 'text', (col) => col.notNull())
    .addColumn('destination_asset_id', 'text', (col) => col.notNull())
    .addColumn('origin_asset_id', 'text', (col) => col.notNull())
    .addColumn('weight_bps', 'integer', (col) => col.notNull())
    .addColumn('spend_amount', 'text', (col) => col.notNull())
    .addColumn('spend_amount_usd', sql`numeric(30,10)`)
    .addColumn('estimated_out_amount', 'text')
    .addColumn('estimated_out_amount_formatted', 'text')
    .addColumn('estimated_out_amount_usd', sql`numeric(30,10)`)
    .addColumn('min_out_amount', 'text')
    .addColumn('deposit_address', 'text', (col) => col.notNull())
    .addColumn('deposit_memo', 'text')
    .addColumn('deposit_type', 'text', (col) => col.notNull())
    .addColumn('amount_in', 'text', (col) => col.notNull())
    .addColumn('amount_in_formatted', 'text', (col) => col.notNull())
    .addColumn('min_amount_out', 'text', (col) => col.notNull())
    .addColumn('amount_out_formatted', 'text', (col) => col.notNull())
    .addColumn('status', 'text', (col) => col.notNull())
    .addColumn('updated_at', 'timestamptz')
    .addColumn('correlation_id', 'text')
    .addColumn('signature', 'text')
    .addColumn('swap_details', 'jsonb')
    .addUniqueConstraint('bucket_order_legs_order_leg_uidx', [
      'order_id',
      'leg_index',
    ])
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_order_legs
      ADD CONSTRAINT bucket_order_legs_order_id_fkey
      FOREIGN KEY (order_id)
      REFERENCES bucket_orders(id)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_order_legs
      ADD CONSTRAINT bucket_order_legs_deposit_type_check
      CHECK (deposit_type IN (${sql.join(DEPOSIT_TYPES.map((v) => sql.lit(v)))}))
    `.compile(db),
  )

  await db.schema
    .createIndex('bucket_order_legs_order_id_idx')
    .on('bucket_order_legs')
    .column('order_id')
    .execute()
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('bucket_order_legs').execute()
  await db.schema.dropTable('bucket_orders').execute()
}
