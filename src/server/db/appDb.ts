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

export type AppDatabase = {
  orders: OrdersTable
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
