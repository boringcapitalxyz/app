import { sql } from 'kysely'
import type { Kysely } from 'kysely'

const ATTEMPT_KINDS = ['INVEST', 'EXIT'] as const
const ATTEMPT_STATES = [
  'PREPARED',
  'PUBLISHED',
  'PROCESSING',
  'SUCCESS',
  'FAILED',
  'REFUNDED',
  'INCOMPLETE_DEPOSIT',
  'AMBIGUOUS',
  'CANCELED',
  'EXPIRED',
] as const
const ACTIVE_ATTEMPT_STATES = ['PREPARED', 'PUBLISHED', 'PROCESSING'] as const
const EXPECTED_INVESTMENT_STATUSES = ['OPEN', 'RUNNING'] as const
const ORDER_STATUSES = [
  'KNOWN_DEPOSIT_TX',
  'PENDING_DEPOSIT',
  'PROCESSING',
  'SUCCESS',
  'INCOMPLETE_DEPOSIT',
  'REFUNDED',
  'FAILED',
] as const

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('order_execution_attempts')
    .addColumn('id', 'uuid', (col) => col.primaryKey())
    .addColumn('kind', 'text', (col) => col.notNull())
    .addColumn('investment_id', 'uuid', (col) => col.notNull())
    .addColumn('intents_account_id', 'text', (col) => col.notNull())
    .addColumn('state', 'text', (col) => col.notNull())
    .addColumn('expected_investment_status', 'text', (col) => col.notNull())
    .addColumn('required_open_order_id', 'uuid')
    .addColumn('publish_intent_hashes', 'jsonb', (col) =>
      col.notNull().defaultTo(sql`'[]'::jsonb`),
    )
    .addColumn('signed_messages_hash', 'text')
    .addColumn('ambiguity_reason', 'text')
    .addColumn('expires_at', 'timestamptz')
    .addColumn('last_observed_at', 'timestamptz')
    .addColumn('created_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addColumn('updated_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE order_execution_attempts
      ADD CONSTRAINT order_execution_attempts_kind_check
      CHECK (kind IN (${sql.join(ATTEMPT_KINDS.map((v) => sql.lit(v)))}))
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE order_execution_attempts
      ADD CONSTRAINT order_execution_attempts_state_check
      CHECK (state IN (${sql.join(ATTEMPT_STATES.map((v) => sql.lit(v)))}))
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE order_execution_attempts
      ADD CONSTRAINT order_execution_attempts_expected_status_check
      CHECK (
        expected_investment_status IN (${sql.join(
          EXPECTED_INVESTMENT_STATUSES.map((v) => sql.lit(v)),
        )})
      )
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE order_execution_attempts
      ADD CONSTRAINT order_execution_attempts_investment_id_fkey
      FOREIGN KEY (investment_id)
      REFERENCES investments(id)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE order_execution_attempts
      ADD CONSTRAINT order_execution_attempts_intents_account_id_fkey
      FOREIGN KEY (intents_account_id)
      REFERENCES users(id)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.schema
    .createIndex('order_execution_attempts_investment_id_idx')
    .on('order_execution_attempts')
    .column('investment_id')
    .execute()

  await db.schema
    .createIndex('order_execution_attempts_state_updated_at_idx')
    .on('order_execution_attempts')
    .columns(['state', 'updated_at'])
    .execute()

  await db.executeQuery(
    sql`
      CREATE UNIQUE INDEX order_execution_attempts_active_investment_uidx
      ON order_execution_attempts (investment_id)
      WHERE state IN (${sql.join(ACTIVE_ATTEMPT_STATES.map((v) => sql.lit(v)))})
    `.compile(db),
  )

  await db.schema
    .createTable('order_execution_attempt_legs')
    .addColumn('id', 'uuid', (col) => col.primaryKey())
    .addColumn('attempt_id', 'uuid', (col) => col.notNull())
    .addColumn('order_id', 'uuid')
    .addColumn('leg_index', 'integer', (col) => col.notNull())
    .addColumn('deposit_address', 'text', (col) => col.notNull())
    .addColumn('deposit_memo', 'text')
    .addColumn('correlation_id', 'text')
    .addColumn('signature', 'text')
    .addColumn('origin_asset_id', 'text', (col) => col.notNull())
    .addColumn('destination_asset_id', 'text', (col) => col.notNull())
    .addColumn('expected_amount_in', 'text', (col) => col.notNull())
    .addColumn('expected_min_amount_out', 'text', (col) => col.notNull())
    .addColumn('status', 'text', (col) => col.notNull())
    .addColumn('matched_provider_correlation_id', 'text')
    .addColumn('matched_intent_hash', 'text')
    .addColumn('matched_tx_hash', 'text')
    .addColumn('last_status_payload', 'jsonb')
    .addColumn('last_observed_at', 'timestamptz')
    .addColumn('created_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addColumn('updated_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addUniqueConstraint('order_execution_attempt_legs_attempt_leg_uidx', [
      'attempt_id',
      'leg_index',
    ])
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE order_execution_attempt_legs
      ADD CONSTRAINT order_execution_attempt_legs_attempt_id_fkey
      FOREIGN KEY (attempt_id)
      REFERENCES order_execution_attempts(id)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE order_execution_attempt_legs
      ADD CONSTRAINT order_execution_attempt_legs_order_id_fkey
      FOREIGN KEY (order_id)
      REFERENCES bucket_orders(id)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE order_execution_attempt_legs
      ADD CONSTRAINT order_execution_attempt_legs_status_check
      CHECK (status IN (${sql.join(ORDER_STATUSES.map((v) => sql.lit(v)))}))
    `.compile(db),
  )

  await db.schema
    .createIndex('order_execution_attempt_legs_attempt_id_idx')
    .on('order_execution_attempt_legs')
    .column('attempt_id')
    .execute()

  await db.schema
    .createIndex('order_execution_attempt_legs_order_id_idx')
    .on('order_execution_attempt_legs')
    .column('order_id')
    .execute()
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('order_execution_attempt_legs').execute()
  await db.schema.dropTable('order_execution_attempts').execute()
}
