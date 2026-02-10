import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('user_identities')
    .addColumn('id', 'uuid', (col) => col.primaryKey())
    .addColumn('user_id', 'text', (col) =>
      col.notNull().references('users.id').onDelete('cascade'),
    )
    .addColumn('chain_type', 'text', (col) => col.notNull())
    .addColumn('address', 'text', (col) => col.notNull())
    .addColumn('created_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addColumn('last_used_at', 'timestamptz')
    .execute()

  await db.executeQuery(
    sql`
      CREATE UNIQUE INDEX user_identities_chain_address_uidx
      ON user_identities (chain_type, address)
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      CREATE INDEX user_identities_user_id_idx
      ON user_identities (user_id)
    `.compile(db),
  )
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('user_identities').execute()
}
