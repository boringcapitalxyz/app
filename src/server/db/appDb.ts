import { Kysely, PostgresDialect } from 'kysely'
import { Pool } from 'pg'

import { getServerEnv } from '@/server/env'

export type OrdersTable = {
  id: string
  basket_id: string
  created_at: string
  updated_at: string
  status: string
  intents_account_id: string
  quote: unknown
  swap_legs: unknown
  deposit_tx_hash: string | null
  deposit_submitted_at: string | null
}

export type BasketsTable = {
  id: string
  owner_account_id: string
  name: string
  description: string
  risk_tag: string
  benchmark_ids: unknown
  compare_days: number
  default_funding_token_id: string | null
  default_spend_amount: string
  default_slippage_bps: number
  created_at: string
  updated_at: string
}

export type BasketComponentsTable = {
  basket_id: string
  asset_id: string
  weight_bps: number
  sort_order: number
}

export type AppDatabase = {
  orders: OrdersTable
  baskets: BasketsTable
  basket_components: BasketComponentsTable
}

let db: Kysely<AppDatabase> | null = null

function getAppDatabaseUrl(): string {
  const env = getServerEnv()
  if (!env.APP_DATABASE_URL) {
    throw new Error('Missing `APP_DATABASE_URL` (set it in app/.env)')
  }
  return env.APP_DATABASE_URL
}

export function getAppDb(): Kysely<AppDatabase> {
  if (db) return db

  const pool = new Pool({
    connectionString: getAppDatabaseUrl(),
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    application_name: 'basket::app',
  })

  db = new Kysely<AppDatabase>({
    dialect: new PostgresDialect({ pool }),
  })

  return db
}

export async function destroyAppDbForTests() {
  if (!db) return
  await db.destroy()
  db = null
}
