import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('bucket_versions')
    .addColumn('bucket_id', 'text', (col) => col.notNull())
    .addColumn('version', 'integer', (col) => col.notNull())
    .addColumn('name', 'text', (col) => col.notNull())
    .addColumn('description', 'text', (col) => col.notNull())
    .addColumn('risk_tag', 'text', (col) => col.notNull())
    .addColumn('compare_days', 'integer', (col) => col.notNull())
    .addColumn('default_funding_token_id', 'text')
    .addColumn('default_spend_amount', 'text', (col) => col.notNull())
    .addColumn('default_slippage_bps', 'integer', (col) => col.notNull())
    .addColumn('created_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addColumn('updated_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addPrimaryKeyConstraint('bucket_versions_pkey', ['bucket_id', 'version'])
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_versions
      ADD CONSTRAINT bucket_versions_bucket_id_fkey
      FOREIGN KEY (bucket_id)
      REFERENCES buckets(id)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.schema
    .createTable('bucket_version_components')
    .addColumn('bucket_id', 'text', (col) => col.notNull())
    .addColumn('version', 'integer', (col) => col.notNull())
    .addColumn('asset_id', 'text', (col) => col.notNull())
    .addColumn('weight_bps', 'integer', (col) => col.notNull())
    .addColumn('sort_order', 'integer', (col) => col.notNull())
    .addPrimaryKeyConstraint('bucket_version_components_pkey', [
      'bucket_id',
      'version',
      'asset_id',
    ])
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_version_components
      ADD CONSTRAINT bucket_version_components_version_fkey
      FOREIGN KEY (bucket_id, version)
      REFERENCES bucket_versions(bucket_id, version)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.schema
    .createIndex('bucket_version_components_bucket_id_version_sort_idx')
    .on('bucket_version_components')
    .columns(['bucket_id', 'version', 'sort_order'])
    .execute()

  await db.schema
    .createTable('bucket_version_benchmarks')
    .addColumn('bucket_id', 'text', (col) => col.notNull())
    .addColumn('version', 'integer', (col) => col.notNull())
    .addColumn('benchmark_id', 'text', (col) => col.notNull())
    .addColumn('sort_order', 'integer', (col) => col.notNull())
    .addPrimaryKeyConstraint('bucket_version_benchmarks_pkey', [
      'bucket_id',
      'version',
      'benchmark_id',
    ])
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_version_benchmarks
      ADD CONSTRAINT bucket_version_benchmarks_version_fkey
      FOREIGN KEY (bucket_id, version)
      REFERENCES bucket_versions(bucket_id, version)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.schema
    .createIndex('bucket_version_benchmarks_bucket_id_version_sort_idx')
    .on('bucket_version_benchmarks')
    .columns(['bucket_id', 'version', 'sort_order'])
    .execute()

  // Seed v1 versions for existing buckets (from the pre-version schema).
  await db.executeQuery(
    sql`
      INSERT INTO bucket_versions (
        bucket_id,
        version,
        name,
        description,
        risk_tag,
        compare_days,
        default_funding_token_id,
        default_spend_amount,
        default_slippage_bps,
        created_at,
        updated_at
      )
      SELECT
        id AS bucket_id,
        1 AS version,
        name,
        description,
        risk_tag,
        compare_days,
        default_funding_token_id,
        default_spend_amount,
        default_slippage_bps,
        created_at,
        updated_at
      FROM buckets
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      INSERT INTO bucket_version_components (
        bucket_id,
        version,
        asset_id,
        weight_bps,
        sort_order
      )
      SELECT
        bucket_id,
        1 AS version,
        asset_id,
        weight_bps,
        sort_order
      FROM bucket_components
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      INSERT INTO bucket_version_benchmarks (
        bucket_id,
        version,
        benchmark_id,
        sort_order
      )
      SELECT
        id AS bucket_id,
        1 AS version,
        t.benchmark_id,
        (t.ord - 1)::int AS sort_order
      FROM buckets
      CROSS JOIN LATERAL jsonb_array_elements_text(benchmark_ids)
        WITH ORDINALITY AS t(benchmark_id, ord)
    `.compile(db),
  )
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('bucket_version_benchmarks').execute()
  await db.schema.dropTable('bucket_version_components').execute()
  await db.schema.dropTable('bucket_versions').execute()
}
