import { sql } from 'kysely'
import type { Kysely } from 'kysely'

type SeedBasket = {
  id: string
  name: string
  description: string
  risk_tag: string
  benchmark_ids: Array<string>
  compare_days: number
  default_funding_token_id: string | null
  default_spend_amount: string
  default_slippage_bps: number
}

type SeedComponent = {
  basket_id: string
  asset_id: string
  weight_bps: number
  sort_order: number
}

const SEED_BASKETS: Array<SeedBasket> = [
  {
    id: 'left-curve',
    name: 'Left-curve',
    description: 'Blue-chip majors for the simple investor.',
    risk_tag: 'medium',
    benchmark_ids: ['bitcoin', 'sp500', 'gold'],
    compare_days: 365,
    default_funding_token_id: null,
    default_spend_amount: '0',
    default_slippage_bps: 50,
  },
  {
    id: 'privacy',
    name: 'Privacy',
    description: 'Privacy-focused assets for the security-minded.',
    risk_tag: 'high',
    benchmark_ids: ['bitcoin', 'sp500', 'gold'],
    compare_days: 365,
    default_funding_token_id: null,
    default_spend_amount: '0',
    default_slippage_bps: 50,
  },
  {
    id: 'most-traded',
    name: 'Most-traded',
    description: 'High-volume assets dominating exchange activity.',
    risk_tag: 'medium',
    benchmark_ids: ['bitcoin', 'sp500', 'gold'],
    compare_days: 365,
    default_funding_token_id: null,
    default_spend_amount: '0',
    default_slippage_bps: 50,
  },
]

const SEED_COMPONENTS: Array<SeedComponent> = [
  {
    basket_id: 'left-curve',
    asset_id: 'nep141:btc.omft.near',
    weight_bps: 7000,
    sort_order: 0,
  },
  {
    basket_id: 'left-curve',
    asset_id: 'nep141:eth.omft.near',
    weight_bps: 3000,
    sort_order: 1,
  },
  {
    basket_id: 'privacy',
    asset_id: 'nep141:zec.omft.near',
    weight_bps: 6700,
    sort_order: 0,
  },
  {
    basket_id: 'privacy',
    asset_id: 'nep141:wrap.near',
    weight_bps: 3300,
    sort_order: 1,
  },
  {
    basket_id: 'most-traded',
    asset_id: 'nep141:btc.omft.near',
    weight_bps: 3000,
    sort_order: 0,
  },
  {
    basket_id: 'most-traded',
    asset_id: 'nep141:eth.omft.near',
    weight_bps: 3000,
    sort_order: 1,
  },
  {
    basket_id: 'most-traded',
    asset_id: 'nep141:sol.omft.near',
    weight_bps: 2000,
    sort_order: 2,
  },
  {
    basket_id: 'most-traded',
    asset_id: 'nep141:xrp.omft.near',
    weight_bps: 2000,
    sort_order: 3,
  },
]

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('baskets')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('name', 'text', (col) => col.notNull())
    .addColumn('description', 'text', (col) => col.notNull())
    .addColumn('risk_tag', 'text', (col) => col.notNull())
    .addColumn('benchmark_ids', 'jsonb', (col) => col.notNull())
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
    .execute()

  await db.schema
    .createTable('basket_components')
    .addColumn('basket_id', 'text', (col) =>
      col.notNull().references('baskets.id').onDelete('cascade'),
    )
    .addColumn('asset_id', 'text', (col) => col.notNull())
    .addColumn('weight_bps', 'integer', (col) => col.notNull())
    .addColumn('sort_order', 'integer', (col) => col.notNull())
    .addPrimaryKeyConstraint('basket_components_pkey', [
      'basket_id',
      'asset_id',
    ])
    .execute()

  await db.schema
    .createIndex('basket_components_basket_id_idx')
    .on('basket_components')
    .column('basket_id')
    .execute()

  const seededBaskets = SEED_BASKETS.map((b) => ({
    ...b,
    benchmark_ids: JSON.stringify(b.benchmark_ids),
  }))

  await (db as unknown as Kysely<any>)
    .insertInto('baskets')
    .values(seededBaskets)
    .execute()
  await (db as unknown as Kysely<any>)
    .insertInto('basket_components')
    .values(SEED_COMPONENTS)
    .execute()
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('basket_components').execute()
  await db.schema.dropTable('baskets').execute()
}
