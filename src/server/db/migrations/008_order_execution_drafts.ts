import { sql } from 'kysely'
import type { Kysely } from 'kysely'

const ORDER_DRAFT_KINDS = ['INVEST', 'EXIT'] as const

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('order_execution_drafts')
    .addColumn('id', 'uuid', (col) => col.primaryKey())
    .addColumn('kind', 'text', (col) => col.notNull())
    .addColumn('investment_id', 'uuid', (col) => col.notNull())
    .addColumn('intents_account_id', 'text', (col) => col.notNull())
    .addColumn('payload_json', 'jsonb', (col) => col.notNull())
    .addColumn('expires_at', 'timestamptz', (col) => col.notNull())
    .addColumn('created_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE order_execution_drafts
      ADD CONSTRAINT order_execution_drafts_kind_check
      CHECK (kind IN (${sql.join(ORDER_DRAFT_KINDS.map((v) => sql.lit(v)))}))
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE order_execution_drafts
      ADD CONSTRAINT order_execution_drafts_investment_id_fkey
      FOREIGN KEY (investment_id)
      REFERENCES investments(id)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE order_execution_drafts
      ADD CONSTRAINT order_execution_drafts_intents_account_id_fkey
      FOREIGN KEY (intents_account_id)
      REFERENCES users(id)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.schema
    .createIndex('order_execution_drafts_expires_at_idx')
    .on('order_execution_drafts')
    .column('expires_at')
    .execute()

  await db.schema
    .createIndex('order_execution_drafts_investment_id_idx')
    .on('order_execution_drafts')
    .column('investment_id')
    .execute()
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('order_execution_drafts').execute()
}
