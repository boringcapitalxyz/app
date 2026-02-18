import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  // Bucket ownership (kept simple as a free-form account id / identifier).
  await db.executeQuery(
    sql`ALTER TABLE buckets ADD COLUMN IF NOT EXISTS owner_account_id text NOT NULL DEFAULT 'system'`.compile(
      db,
    ),
  )

  // Ensure each order points to a valid bucket.
  await db.executeQuery(
    sql`ALTER TABLE orders ADD CONSTRAINT orders_bucket_id_fkey FOREIGN KEY (bucket_id) REFERENCES buckets(id) ON DELETE CASCADE`.compile(
      db,
    ),
  )

  await db.executeQuery(
    sql`CREATE INDEX IF NOT EXISTS orders_bucket_id_idx ON orders (bucket_id)`.compile(
      db,
    ),
  )
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_bucket_id_fkey`.compile(
      db,
    ),
  )

  await db.executeQuery(
    sql`DROP INDEX IF EXISTS orders_bucket_id_idx`.compile(db),
  )

  await db.executeQuery(
    sql`ALTER TABLE buckets DROP COLUMN IF EXISTS owner_account_id`.compile(db),
  )
}
