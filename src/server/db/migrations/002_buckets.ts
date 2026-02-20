import { sql } from 'kysely'
import type { Kysely } from 'kysely'

type SeedBucket = {
  id: string
  name: string
  description: string
  riskTag: string
  benchmarkIds: Array<string>
}

type SeedComponent = {
  bucketId: string
  assetId: string
  weightBps: number
  sortOrder: number
}

const SYSTEM_USER_ID = 'system'
const DEFAULT_COMPARE_DAYS = 365
const DEFAULT_SPEND_AMOUNT = '0'
const DEFAULT_SLIPPAGE_BPS = 50

const SEED_BUCKETS: Array<SeedBucket> = [
  {
    id: 'left-curve',
    name: 'Left-curve',
    description: 'Blue-chip majors for the simple investor.',
    riskTag: 'medium',
    benchmarkIds: ['bitcoin', 'sp500', 'gold'],
  },
  {
    id: 'trinity-bucket',
    name: 'TRINITY',
    description: 'Core majors balanced across BTC, ETH, and SOL.',
    riskTag: 'medium',
    benchmarkIds: ['bitcoin', 'sp500', 'gold'],
  },
  {
    id: 'most-traded',
    name: 'Most-traded',
    description: 'High-volume assets dominating exchange activity.',
    riskTag: 'medium',
    benchmarkIds: ['bitcoin', 'sp500', 'gold'],
  },
]

const SEED_COMPONENTS: Array<SeedComponent> = [
  {
    bucketId: 'left-curve',
    assetId: 'nep141:btc.omft.near',
    weightBps: 7000,
    sortOrder: 0,
  },
  {
    bucketId: 'left-curve',
    assetId: 'nep141:eth.omft.near',
    weightBps: 3000,
    sortOrder: 1,
  },
  {
    bucketId: 'trinity-bucket',
    assetId: 'nep141:btc.omft.near',
    weightBps: 4000,
    sortOrder: 0,
  },
  {
    bucketId: 'trinity-bucket',
    assetId: 'nep141:eth.omft.near',
    weightBps: 3000,
    sortOrder: 1,
  },
  {
    bucketId: 'trinity-bucket',
    assetId: 'nep141:sol.omft.near',
    weightBps: 3000,
    sortOrder: 2,
  },
  {
    bucketId: 'most-traded',
    assetId: 'nep141:btc.omft.near',
    weightBps: 3000,
    sortOrder: 0,
  },
  {
    bucketId: 'most-traded',
    assetId: 'nep141:eth.omft.near',
    weightBps: 3000,
    sortOrder: 1,
  },
  {
    bucketId: 'most-traded',
    assetId: 'nep141:sol.omft.near',
    weightBps: 2000,
    sortOrder: 2,
  },
  {
    bucketId: 'most-traded',
    assetId: 'nep141:xrp.omft.near',
    weightBps: 2000,
    sortOrder: 3,
  },
]

export async function up(db: Kysely<unknown>): Promise<void> {
  const anyDb = db as unknown as Kysely<any>

  await anyDb
    .insertInto('users')
    .values({ id: SYSTEM_USER_ID, last_seen_at: sql`now()` })
    .onConflict((oc) => oc.column('id').doNothing())
    .execute()

  await db.schema
    .createTable('buckets')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('owner_account_id', 'text', (col) => col.notNull())
    .addColumn('created_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addColumn('updated_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE buckets
      ADD CONSTRAINT buckets_owner_account_id_fkey
      FOREIGN KEY (owner_account_id)
      REFERENCES users(id)
      ON DELETE RESTRICT
    `.compile(db),
  )

  await db.schema
    .createIndex('buckets_owner_idx')
    .on('buckets')
    .column('owner_account_id')
    .execute()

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

  await db.executeQuery(
    sql`
      CREATE INDEX bucket_versions_bucket_version_desc_idx
      ON bucket_versions (bucket_id, version DESC)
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
    .addUniqueConstraint('bucket_version_components_bucket_version_sort_uidx', [
      'bucket_id',
      'version',
      'sort_order',
    ])
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_version_components
      ADD CONSTRAINT bucket_version_components_bucket_version_fkey
      FOREIGN KEY (bucket_id, version)
      REFERENCES bucket_versions(bucket_id, version)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_version_components
      ADD CONSTRAINT bucket_version_components_weight_bps_check
      CHECK (weight_bps > 0 AND weight_bps <= 10000)
    `.compile(db),
  )

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_version_components
      ADD CONSTRAINT bucket_version_components_sort_order_check
      CHECK (sort_order >= 0)
    `.compile(db),
  )

  await db.schema
    .createIndex('bucket_version_components_bucket_version_sort_idx')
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
    .addUniqueConstraint('bucket_version_benchmarks_bucket_version_sort_uidx', [
      'bucket_id',
      'version',
      'sort_order',
    ])
    .execute()

  await db.executeQuery(
    sql`
      ALTER TABLE bucket_version_benchmarks
      ADD CONSTRAINT bucket_version_benchmarks_bucket_version_fkey
      FOREIGN KEY (bucket_id, version)
      REFERENCES bucket_versions(bucket_id, version)
      ON DELETE CASCADE
    `.compile(db),
  )

  await db.schema
    .createIndex('bucket_version_benchmarks_bucket_version_sort_idx')
    .on('bucket_version_benchmarks')
    .columns(['bucket_id', 'version', 'sort_order'])
    .execute()

  const nowIso = new Date().toISOString()

  await anyDb
    .insertInto('buckets')
    .values(
      SEED_BUCKETS.map((bucket) => ({
        id: bucket.id,
        owner_account_id: SYSTEM_USER_ID,
        created_at: nowIso,
        updated_at: nowIso,
      })),
    )
    .execute()

  await anyDb
    .insertInto('bucket_versions')
    .values(
      SEED_BUCKETS.map((bucket) => ({
        bucket_id: bucket.id,
        version: 1,
        name: bucket.name,
        description: bucket.description,
        risk_tag: bucket.riskTag,
        compare_days: DEFAULT_COMPARE_DAYS,
        default_funding_token_id: null,
        default_spend_amount: DEFAULT_SPEND_AMOUNT,
        default_slippage_bps: DEFAULT_SLIPPAGE_BPS,
        created_at: nowIso,
        updated_at: nowIso,
      })),
    )
    .execute()

  await anyDb
    .insertInto('bucket_version_components')
    .values(
      SEED_COMPONENTS.map((component) => ({
        bucket_id: component.bucketId,
        version: 1,
        asset_id: component.assetId,
        weight_bps: component.weightBps,
        sort_order: component.sortOrder,
      })),
    )
    .execute()

  await anyDb
    .insertInto('bucket_version_benchmarks')
    .values(
      SEED_BUCKETS.flatMap((bucket) =>
        bucket.benchmarkIds.map((benchmarkId, sortOrder) => ({
          bucket_id: bucket.id,
          version: 1,
          benchmark_id: benchmarkId,
          sort_order: sortOrder,
        })),
      ),
    )
    .execute()
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('bucket_version_benchmarks').execute()
  await db.schema.dropTable('bucket_version_components').execute()
  await db.schema.dropTable('bucket_versions').execute()
  await db.schema.dropTable('buckets').execute()
}
