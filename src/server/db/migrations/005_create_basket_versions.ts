import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('basket_versions')
    .addColumn('basket_id', 'text', (col) => col.notNull())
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
    .addPrimaryKeyConstraint('basket_versions_pkey', ['basket_id', 'version'])
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE basket_versions
      ADD CONSTRAINT basket_versions_basket_id_fkey
      FOREIGN KEY (basket_id)
      REFERENCES baskets(id)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.schema
    .createTable('basket_version_components')
    .addColumn('basket_id', 'text', (col) => col.notNull())
    .addColumn('version', 'integer', (col) => col.notNull())
    .addColumn('asset_id', 'text', (col) => col.notNull())
    .addColumn('weight_bps', 'integer', (col) => col.notNull())
    .addColumn('sort_order', 'integer', (col) => col.notNull())
    .addPrimaryKeyConstraint('basket_version_components_pkey', [
      'basket_id',
      'version',
      'asset_id',
    ])
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE basket_version_components
      ADD CONSTRAINT basket_version_components_version_fkey
      FOREIGN KEY (basket_id, version)
      REFERENCES basket_versions(basket_id, version)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.schema
    .createIndex('basket_version_components_basket_id_version_sort_idx')
    .on('basket_version_components')
    .columns(['basket_id', 'version', 'sort_order'])
    .execute()

  await db.schema
    .createTable('basket_version_benchmarks')
    .addColumn('basket_id', 'text', (col) => col.notNull())
    .addColumn('version', 'integer', (col) => col.notNull())
    .addColumn('benchmark_id', 'text', (col) => col.notNull())
    .addColumn('sort_order', 'integer', (col) => col.notNull())
    .addPrimaryKeyConstraint('basket_version_benchmarks_pkey', [
      'basket_id',
      'version',
      'benchmark_id',
    ])
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE basket_version_benchmarks
      ADD CONSTRAINT basket_version_benchmarks_version_fkey
      FOREIGN KEY (basket_id, version)
      REFERENCES basket_versions(basket_id, version)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.schema
    .createIndex('basket_version_benchmarks_basket_id_version_sort_idx')
    .on('basket_version_benchmarks')
    .columns(['basket_id', 'version', 'sort_order'])
    .execute()

  // Seed v1 versions for existing baskets (from the pre-version schema).
  await db.executeQuery(
    sql`
      INSERT INTO basket_versions (
        basket_id,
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
        id AS basket_id,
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
      FROM baskets
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      INSERT INTO basket_version_components (
        basket_id,
        version,
        asset_id,
        weight_bps,
        sort_order
      )
      SELECT
        basket_id,
        1 AS version,
        asset_id,
        weight_bps,
        sort_order
      FROM basket_components
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      INSERT INTO basket_version_benchmarks (
        basket_id,
        version,
        benchmark_id,
        sort_order
      )
      SELECT
        id AS basket_id,
        1 AS version,
        t.benchmark_id,
        (t.ord - 1)::int AS sort_order
      FROM baskets
      CROSS JOIN LATERAL jsonb_array_elements_text(benchmark_ids)
        WITH ORDINALITY AS t(benchmark_id, ord)
    `.compile(db),
  )
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('basket_version_benchmarks').execute()
  await db.schema.dropTable('basket_version_components').execute()
  await db.schema.dropTable('basket_versions').execute()
}
