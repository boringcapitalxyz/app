import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('benchmark_price_points')
    .addColumn('benchmark_id', 'text', (col) => col.notNull())
    .addColumn('interval', 'text', (col) => col.notNull())
    .addColumn('t', 'timestamptz', (col) => col.notNull())
    .addColumn('value_usd', sql`numeric(30,10)`, (col) => col.notNull())
    .addColumn('source', 'text', (col) => col.notNull())
    .addColumn('fetched_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addPrimaryKeyConstraint('benchmark_price_points_pkey', [
      'benchmark_id',
      'interval',
      't',
      'source',
    ])
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE benchmark_price_points
      ADD CONSTRAINT benchmark_price_points_interval_check
      CHECK (interval IN ('1h', '1d'))
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE benchmark_price_points
      ADD CONSTRAINT benchmark_price_points_source_check
      CHECK (source IN ('stooq', 'manual'))
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      CREATE INDEX benchmark_price_points_id_interval_t_desc_idx
      ON benchmark_price_points (benchmark_id, interval, t DESC)
    `.compile(db),
  )
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('benchmark_price_points').execute()
}
