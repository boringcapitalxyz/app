import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`
      CREATE TABLE IF NOT EXISTS benchmark_price_points (
        benchmark_id text NOT NULL,
        interval text NOT NULL,
        t timestamptz NOT NULL,
        value_usd numeric NOT NULL,
        source text NOT NULL DEFAULT '',
        fetched_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (benchmark_id, interval, t)
      )
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      CREATE INDEX IF NOT EXISTS benchmark_price_points_benchmark_interval_t_idx
      ON benchmark_price_points (benchmark_id, interval, t DESC)
    `.compile(db),
  )
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('benchmark_price_points').ifExists().execute()
}
