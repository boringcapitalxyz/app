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
const ACTIVE_ORDER_STATUSES = [
  'PENDING_DEPOSIT',
  'KNOWN_DEPOSIT_TX',
  'PROCESSING',
] as const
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
const LEGACY_DEPOSIT_TYPES = ['INTENTS', 'ORIGIN_CHAIN'] as const

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1
          FROM investments investment
          JOIN order_execution_attempts attempt
            ON attempt.id = investment.pending_order_id
          WHERE attempt.state IN (${sql.join(
            ACTIVE_ATTEMPT_STATES.map((value) => sql.lit(value)),
          )})
        ) THEN
          RAISE EXCEPTION
            'Cannot simplify order lifecycle while investments still point at active order_execution_attempts';
        END IF;
      END
      $$;
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      UPDATE investments investment
      SET pending_order_id = NULL
      WHERE investment.pending_order_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1
          FROM order_execution_drafts draft
          WHERE draft.id = investment.pending_order_id
        )
        AND NOT EXISTS (
          SELECT 1
          FROM bucket_orders bucket_order
          WHERE bucket_order.id = investment.pending_order_id
            AND bucket_order.status IN (${sql.join(
              ACTIVE_ORDER_STATUSES.map((value) => sql.lit(value)),
            )})
        )
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      DELETE FROM order_execution_drafts
      WHERE expires_at <= now()
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      DELETE FROM order_execution_drafts
      WHERE id IN (
        SELECT id
        FROM (
          SELECT
            id,
            row_number() OVER (
              PARTITION BY investment_id
              ORDER BY created_at DESC, id DESC
            ) AS row_num
          FROM order_execution_drafts
        ) ranked
        WHERE ranked.row_num > 1
      )
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1
          FROM order_execution_attempts attempt
          WHERE attempt.state IN (${sql.join(
            ACTIVE_ATTEMPT_STATES.map((value) => sql.lit(value)),
          )})
            AND NOT EXISTS (
              SELECT 1
              FROM bucket_orders bucket_order
              WHERE bucket_order.id = attempt.id
            )
            AND NOT EXISTS (
              SELECT 1
              FROM order_execution_drafts draft
              WHERE draft.investment_id = attempt.investment_id
                AND draft.kind = attempt.kind
            )
        ) THEN
          RAISE EXCEPTION
            'Cannot simplify order lifecycle while active order_execution_attempts remain without matching bucket_orders or order_execution_drafts';
        END IF;
      END
      $$;
    `.compile(db),
  )

  await db.executeQuery(
    sql`DROP TABLE IF EXISTS order_execution_attempt_legs`.compile(db),
  )

  await db.executeQuery(
    sql`DROP TABLE IF EXISTS order_execution_attempts`.compile(db),
  )

  await db.executeQuery(
    sql`DROP INDEX IF EXISTS investments_pending_order_uidx`.compile(db),
  )

  await db.executeQuery(
    sql`
      CREATE UNIQUE INDEX order_execution_drafts_investment_uidx
      ON order_execution_drafts (investment_id)
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      CREATE UNIQUE INDEX bucket_orders_active_investment_uidx
      ON bucket_orders (investment_id)
      WHERE status IN (${sql.join(
        ACTIVE_ORDER_STATUSES.map((value) => sql.lit(value)),
      )})
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE investments
      DROP COLUMN IF EXISTS pending_order_id
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_orders
      DROP CONSTRAINT IF EXISTS bucket_orders_deposit_type_check
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_order_legs
      DROP CONSTRAINT IF EXISTS bucket_order_legs_deposit_type_check
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_orders
      DROP COLUMN IF EXISTS deposit_type
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_order_legs
      DROP COLUMN IF EXISTS deposit_type
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_order_legs
      RENAME COLUMN amount_out_formatted TO quoted_out_amount_formatted
    `.compile(db),
  )

  await db.schema
    .alterTable('bucket_order_legs')
    .addColumn('executed_out_amount', 'text')
    .addColumn('executed_out_amount_formatted', 'text')
    .execute()
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('bucket_order_legs')
    .dropColumn('executed_out_amount')
    .dropColumn('executed_out_amount_formatted')
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_order_legs
      RENAME COLUMN quoted_out_amount_formatted TO amount_out_formatted
    `.compile(db),
  )

  await db.schema
    .alterTable('bucket_orders')
    .addColumn('deposit_type', 'text', (col) =>
      col.notNull().defaultTo(sql`'INTENTS'`),
    )
    .execute()

  await db.schema
    .alterTable('bucket_order_legs')
    .addColumn('deposit_type', 'text', (col) =>
      col.notNull().defaultTo(sql`'INTENTS'`),
    )
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_orders
      ADD CONSTRAINT bucket_orders_deposit_type_check
      CHECK (
        deposit_type IN (${sql.join(
          LEGACY_DEPOSIT_TYPES.map((value) => sql.lit(value)),
        )})
      )
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_order_legs
      ADD CONSTRAINT bucket_order_legs_deposit_type_check
      CHECK (
        deposit_type IN (${sql.join(
          LEGACY_DEPOSIT_TYPES.map((value) => sql.lit(value)),
        )})
      )
    `.compile(db),
  )

  await db.executeQuery(
    sql`DROP INDEX IF EXISTS bucket_orders_active_investment_uidx`.compile(db),
  )

  await db.executeQuery(
    sql`DROP INDEX IF EXISTS order_execution_drafts_investment_uidx`.compile(
      db,
    ),
  )

  await db.schema
    .alterTable('investments')
    .addColumn('pending_order_id', 'uuid')
    .execute()

  await db.executeQuery(
    sql`
      CREATE UNIQUE INDEX investments_pending_order_uidx
      ON investments (pending_order_id)
      WHERE pending_order_id IS NOT NULL
    `.compile(db),
  )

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
      CHECK (kind IN (${sql.join(ATTEMPT_KINDS.map((value) => sql.lit(value)))}))
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE order_execution_attempts
      ADD CONSTRAINT order_execution_attempts_state_check
      CHECK (state IN (${sql.join(ATTEMPT_STATES.map((value) => sql.lit(value)))}))
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE order_execution_attempts
      ADD CONSTRAINT order_execution_attempts_expected_status_check
      CHECK (
        expected_investment_status IN (${sql.join(
          EXPECTED_INVESTMENT_STATUSES.map((value) => sql.lit(value)),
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
      WHERE state IN (${sql.join(
        ACTIVE_ATTEMPT_STATES.map((value) => sql.lit(value)),
      )})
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
      CHECK (status IN (${sql.join(ORDER_STATUSES.map((value) => sql.lit(value)))}))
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
