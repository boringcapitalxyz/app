import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('basket_orders')
    .addColumn('id', 'uuid', (col) => col.primaryKey())
    .addColumn('basket_id', 'text', (col) => col.notNull())
    .addColumn('basket_version', 'integer', (col) => col.notNull())
    .addColumn('created_at', 'timestamptz', (col) => col.notNull())
    .addColumn('updated_at', 'timestamptz', (col) => col.notNull())
    .addColumn('status', 'text', (col) => col.notNull())
    .addColumn('intents_account_id', 'text', (col) => col.notNull())
    .addColumn('kind', 'text', (col) => col.notNull())
    .addColumn('exit_for_order_id', 'uuid')
    .addColumn('funding_token_id', 'text', (col) => col.notNull())
    .addColumn('spend_amount', 'text', (col) => col.notNull())
    .addColumn('slippage_bps', 'integer', (col) => col.notNull())
    .addColumn('deposit_type', 'text', (col) => col.notNull())
    .addColumn('disclaimer', 'text', (col) => col.notNull())
    .addColumn('deposit_tx_hash', 'text')
    .addColumn('deposit_submitted_at', 'timestamptz')
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE basket_orders
      ADD CONSTRAINT basket_orders_basket_version_fkey
      FOREIGN KEY (basket_id, basket_version)
      REFERENCES basket_versions(basket_id, version)
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE basket_orders
      ADD CONSTRAINT basket_orders_exit_requires_link_check
      CHECK (
        kind <> 'EXIT'
        OR exit_for_order_id IS NOT NULL
      )
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE basket_orders
      ADD CONSTRAINT basket_orders_exit_for_order_id_fkey
      FOREIGN KEY (exit_for_order_id)
      REFERENCES basket_orders(id)
      ON DELETE SET NULL
    `.compile(db),
  )

  await db.schema
    .createIndex('basket_orders_account_created_at_idx')
    .on('basket_orders')
    .columns(['intents_account_id', 'created_at'])
    .execute()

  await db.schema
    .createIndex('basket_orders_basket_id_created_at_idx')
    .on('basket_orders')
    .columns(['basket_id', 'created_at'])
    .execute()

  await db.schema
    .createTable('basket_order_legs')
    .addColumn('id', 'uuid', (col) => col.primaryKey())
    .addColumn('order_id', 'uuid', (col) => col.notNull())
    .addColumn('leg_index', 'integer', (col) => col.notNull())
    .addColumn('quote_asset_id', 'text', (col) => col.notNull())
    .addColumn('destination_asset_id', 'text', (col) => col.notNull())
    .addColumn('origin_asset_id', 'text', (col) => col.notNull())
    .addColumn('weight_bps', 'integer', (col) => col.notNull())
    .addColumn('spend_amount', 'text', (col) => col.notNull())
    .addColumn('spend_amount_usd', 'text')
    .addColumn('estimated_out_amount', 'text')
    .addColumn('estimated_out_amount_formatted', 'text')
    .addColumn('estimated_out_amount_usd', 'text')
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
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE basket_order_legs
      ADD CONSTRAINT basket_order_legs_order_id_fkey
      FOREIGN KEY (order_id)
      REFERENCES basket_orders(id)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      CREATE UNIQUE INDEX basket_order_legs_order_id_leg_index_uidx
      ON basket_order_legs (order_id, leg_index)
    `.compile(db),
  )

  await db.schema
    .createIndex('basket_order_legs_order_id_idx')
    .on('basket_order_legs')
    .column('order_id')
    .execute()
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('basket_order_legs').execute()
  await db.schema.dropTable('basket_orders').execute()
}
