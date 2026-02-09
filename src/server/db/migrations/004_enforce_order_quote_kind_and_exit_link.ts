import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  // Backfill quote.kind for legacy orders (pre-kind schema).
  await db.executeQuery(
    sql`
      UPDATE orders
      SET quote = jsonb_set(
        quote,
        '{kind}',
        to_jsonb(
          CASE
            WHEN quote->>'spendAmount' = 'ALL' THEN 'EXIT'
            ELSE 'INVEST'
          END
        ),
        true
      )
      WHERE quote->>'kind' IS NULL
    `.compile(db),
  )

  // Enforce presence + allowed values of quote.kind.
  await db.executeQuery(
    sql`
      ALTER TABLE orders
      ADD CONSTRAINT orders_quote_kind_check
      CHECK ((quote->>'kind') IN ('INVEST', 'EXIT'))
    `.compile(db),
  )

  // Enforce that EXIT quotes always point back to the exited investment.
  await db.executeQuery(
    sql`
      ALTER TABLE orders
      ADD CONSTRAINT orders_exit_requires_exit_for_order_id_check
      CHECK (
        (quote->>'kind') <> 'EXIT'
        OR NULLIF(quote->>'exitForOrderId', '') IS NOT NULL
      )
    `.compile(db),
  )
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_exit_requires_exit_for_order_id_check`.compile(
      db,
    ),
  )

  await db.executeQuery(
    sql`ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_quote_kind_check`.compile(
      db,
    ),
  )
}
