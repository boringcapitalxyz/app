import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('v2_tokens')
    .addColumn('token_id', 'text', (col) => col.primaryKey())
    .addColumn('chain_type', 'text', (col) => col.notNull())
    .addColumn('contract_address', 'text')
    .addColumn('decimals', 'integer', (col) => col.notNull())
    .addColumn('symbol', 'text', (col) => col.notNull())
    .addColumn('name', 'text')
    .addColumn('icon_url', 'text')
    .addColumn('coingecko_id', 'text')
    .addColumn('source', 'text', (col) => col.notNull())
    .addColumn('updated_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE v2_tokens
      ADD CONSTRAINT v2_tokens_chain_type_check
      CHECK (chain_type IN ('near', 'evm', 'solana'))
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE v2_tokens
      ADD CONSTRAINT v2_tokens_source_check
      CHECK (source IN ('oneclick_tokens', 'manual'))
    `.compile(db),
  )

  await db.schema
    .createTable('v2_token_price_points')
    .addColumn('token_id', 'text', (col) => col.notNull())
    .addColumn('interval', 'text', (col) => col.notNull())
    .addColumn('t', 'timestamptz', (col) => col.notNull())
    .addColumn('price_usd', sql`numeric(30,10)`, (col) => col.notNull())
    .addColumn('source', 'text', (col) => col.notNull())
    .addColumn('fetched_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addPrimaryKeyConstraint('v2_token_price_points_pkey', [
      'token_id',
      'interval',
      't',
      'source',
    ])
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE v2_token_price_points
      ADD CONSTRAINT v2_token_price_points_token_id_fkey
      FOREIGN KEY (token_id)
      REFERENCES v2_tokens(token_id)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE v2_token_price_points
      ADD CONSTRAINT v2_token_price_points_interval_check
      CHECK (interval IN ('1h', '1d'))
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE v2_token_price_points
      ADD CONSTRAINT v2_token_price_points_source_check
      CHECK (source IN ('coingecko', 'oneclick', 'manual'))
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      CREATE INDEX v2_token_price_points_token_interval_t_desc_idx
      ON v2_token_price_points (token_id, interval, t DESC)
    `.compile(db),
  )

  await db.schema
    .createTable('v2_ledger_transactions')
    .addColumn('id', 'uuid', (col) => col.primaryKey())
    .addColumn('user_id', 'text', (col) => col.notNull())
    .addColumn('occurred_at', 'timestamptz', (col) => col.notNull())
    .addColumn('source', 'text', (col) => col.notNull())
    .addColumn('source_ref', 'text', (col) => col.notNull())
    .addColumn('order_id', 'uuid')
    .addColumn('intent_hash', 'text')
    .addColumn('tx_hash', 'text')
    .addColumn('block_height', 'bigint')
    .addColumn('block_timestamp', 'timestamptz')
    .addColumn('is_provisional', 'boolean', (col) =>
      col.notNull().defaultTo(false),
    )
    .addColumn('metadata', 'jsonb')
    .addColumn('created_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE v2_ledger_transactions
      ADD CONSTRAINT v2_ledger_transactions_user_id_fkey
      FOREIGN KEY (user_id)
      REFERENCES users(id)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE v2_ledger_transactions
      ADD CONSTRAINT v2_ledger_transactions_order_id_fkey
      FOREIGN KEY (order_id)
      REFERENCES bucket_orders(id)
      ON DELETE SET NULL
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE v2_ledger_transactions
      ADD CONSTRAINT v2_ledger_transactions_source_check
      CHECK (source IN ('order', 'near_reconcile', 'manual'))
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      CREATE UNIQUE INDEX v2_ledger_transactions_user_source_ref_uidx
      ON v2_ledger_transactions (user_id, source, source_ref)
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      CREATE INDEX v2_ledger_transactions_user_occurred_at_desc_idx
      ON v2_ledger_transactions (user_id, occurred_at DESC)
    `.compile(db),
  )

  await db.schema
    .createTable('v2_ledger_entries')
    .addColumn('id', 'uuid', (col) => col.primaryKey())
    .addColumn('ledger_transaction_id', 'uuid', (col) => col.notNull())
    .addColumn('token_id', 'text', (col) => col.notNull())
    .addColumn('delta_base', sql`numeric(78,0)`, (col) => col.notNull())
    .addColumn('delta_usd', sql`numeric(30,10)`)
    .addColumn('created_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE v2_ledger_entries
      ADD CONSTRAINT v2_ledger_entries_ledger_transaction_id_fkey
      FOREIGN KEY (ledger_transaction_id)
      REFERENCES v2_ledger_transactions(id)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE v2_ledger_entries
      ADD CONSTRAINT v2_ledger_entries_token_id_fkey
      FOREIGN KEY (token_id)
      REFERENCES v2_tokens(token_id)
      ON DELETE RESTRICT
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      CREATE UNIQUE INDEX v2_ledger_entries_ledger_tx_token_uidx
      ON v2_ledger_entries (ledger_transaction_id, token_id)
    `.compile(db),
  )

  await db.schema
    .createIndex('v2_ledger_entries_token_id_idx')
    .on('v2_ledger_entries')
    .column('token_id')
    .execute()

  await db.schema
    .createIndex('v2_ledger_entries_ledger_transaction_id_idx')
    .on('v2_ledger_entries')
    .column('ledger_transaction_id')
    .execute()

  await db.schema
    .createTable('v2_order_leg_status_events')
    .addColumn('id', 'uuid', (col) => col.primaryKey())
    .addColumn('bucket_order_leg_id', 'uuid', (col) => col.notNull())
    .addColumn('observed_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addColumn('status', 'text', (col) => col.notNull())
    .addColumn('amount_in_base', sql`numeric(78,0)`)
    .addColumn('amount_out_base', sql`numeric(78,0)`)
    .addColumn('intent_hash', 'text')
    .addColumn('tx_hash', 'text')
    .addColumn('swap_details', 'jsonb')
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE v2_order_leg_status_events
      ADD CONSTRAINT v2_order_leg_status_events_order_leg_id_fkey
      FOREIGN KEY (bucket_order_leg_id)
      REFERENCES bucket_order_legs(id)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      CREATE INDEX v2_order_leg_status_events_leg_observed_at_desc_idx
      ON v2_order_leg_status_events (bucket_order_leg_id, observed_at DESC)
    `.compile(db),
  )

  await db.schema
    .createTable('v2_order_leg_quotes')
    .addColumn('id', 'uuid', (col) => col.primaryKey())
    .addColumn('bucket_order_leg_id', 'uuid', (col) => col.notNull())
    .addColumn('quoted_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addColumn('is_dry_run', 'boolean', (col) => col.notNull().defaultTo(false))
    .addColumn('amount_in_usd', sql`numeric(30,10)`)
    .addColumn('amount_out_est_base', sql`numeric(78,0)`)
    .addColumn('amount_out_min_base', sql`numeric(78,0)`)
    .addColumn('request_json', 'jsonb', (col) => col.notNull())
    .addColumn('response_json', 'jsonb', (col) => col.notNull())
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE v2_order_leg_quotes
      ADD CONSTRAINT v2_order_leg_quotes_order_leg_id_fkey
      FOREIGN KEY (bucket_order_leg_id)
      REFERENCES bucket_order_legs(id)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      CREATE INDEX v2_order_leg_quotes_leg_quoted_at_desc_idx
      ON v2_order_leg_quotes (bucket_order_leg_id, quoted_at DESC)
    `.compile(db),
  )
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('v2_order_leg_quotes').execute()
  await db.schema.dropTable('v2_order_leg_status_events').execute()
  await db.schema.dropTable('v2_ledger_entries').execute()
  await db.schema.dropTable('v2_ledger_transactions').execute()
  await db.schema.dropTable('v2_token_price_points').execute()
  await db.schema.dropTable('v2_tokens').execute()
}
