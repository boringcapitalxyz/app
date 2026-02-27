import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`
      DELETE FROM benchmark_price_points
      WHERE benchmark_id = 'sp500'
        AND interval IN ('1d', 'day')
        AND source = 'coingecko'
    `.compile(db),
  )
}

export async function down(_db: Kysely<unknown>): Promise<void> {
  // Data-delete migration cannot be rolled back safely.
}
