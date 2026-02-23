import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`
      ALTER TABLE benchmark_price_points
      DROP CONSTRAINT IF EXISTS benchmark_price_points_source_check
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE benchmark_price_points
      ADD CONSTRAINT benchmark_price_points_source_check
      CHECK (source IN ('stooq', 'coingecko', 'manual'))
    `.compile(db),
  )
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`
      ALTER TABLE benchmark_price_points
      DROP CONSTRAINT IF EXISTS benchmark_price_points_source_check
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE benchmark_price_points
      ADD CONSTRAINT benchmark_price_points_source_check
      CHECK (source IN ('stooq', 'manual'))
    `.compile(db),
  )
}
