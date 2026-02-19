import { sql } from 'kysely'
import type { Kysely } from 'kysely'

const AUTH_CHAIN_TYPES = ['near', 'evm', 'solana', 'webauthn'] as const

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`CREATE EXTENSION IF NOT EXISTS pgcrypto`.compile(db),
  )

  await db.schema
    .createTable('users')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('created_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addColumn('last_seen_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .execute()

  await db.schema
    .createIndex('users_last_seen_at_idx')
    .on('users')
    .column('last_seen_at')
    .execute()

  await db.schema
    .createTable('user_identities')
    .addColumn('id', 'uuid', (col) =>
      col.primaryKey().defaultTo(sql`gen_random_uuid()`),
    )
    .addColumn('user_id', 'text', (col) => col.notNull())
    .addColumn('chain_type', 'text', (col) => col.notNull())
    .addColumn('address', 'text', (col) => col.notNull())
    .addColumn('created_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addColumn('last_used_at', 'timestamptz')
    .addUniqueConstraint('user_identities_chain_address_uidx', [
      'chain_type',
      'address',
    ])
    .addUniqueConstraint('user_identities_user_chain_address_uidx', [
      'user_id',
      'chain_type',
      'address',
    ])
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE user_identities
      ADD CONSTRAINT user_identities_user_id_fkey
      FOREIGN KEY (user_id)
      REFERENCES users(id)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE user_identities
      ADD CONSTRAINT user_identities_chain_type_check
      CHECK (chain_type IN (${sql.join(AUTH_CHAIN_TYPES.map((v) => sql.lit(v)))}))
    `.compile(db),
  )

  await db.schema
    .createIndex('user_identities_user_id_idx')
    .on('user_identities')
    .column('user_id')
    .execute()

  await db.schema
    .createTable('login_challenges')
    .addColumn('id', 'uuid', (col) => col.primaryKey())
    .addColumn('user_chain_type', 'text', (col) => col.notNull())
    .addColumn('user_address', 'text', (col) => col.notNull())
    .addColumn('payload', 'text', (col) => col.notNull())
    .addColumn('nonce', 'bytea', (col) => col.notNull())
    .addColumn('recipient', 'text', (col) => col.notNull())
    .addColumn('created_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addColumn('expires_at', 'timestamptz', (col) => col.notNull())
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE login_challenges
      ADD CONSTRAINT login_challenges_user_chain_type_check
      CHECK (user_chain_type IN (${sql.join(AUTH_CHAIN_TYPES.map((v) => sql.lit(v)))}))
    `.compile(db),
  )

  await db.schema
    .createIndex('login_challenges_expires_at_idx')
    .on('login_challenges')
    .column('expires_at')
    .execute()
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('login_challenges').execute()
  await db.schema.dropTable('user_identities').execute()
  await db.schema.dropTable('users').execute()
}
