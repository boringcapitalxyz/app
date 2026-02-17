import { Kysely, PostgresDialect } from 'kysely'
import { Pool } from 'pg'
import type { Generated } from 'kysely'

import { getServerEnv } from '@/server/env'

export type UsersTable = {
  id: string
  created_at: Generated<string>
  last_seen_at: string | null
}

export type UserIdentitiesTable = {
  id: string
  user_id: string
  chain_type: string
  address: string
  created_at: Generated<string>
  last_used_at: string | null
}

export type LoginChallengesTable = {
  id: string
  user_chain_type: string
  user_address: string
  payload: string
  nonce: Uint8Array
  recipient: string
  created_at: Generated<string>
  expires_at: string
}

export type BasketsTable = {
  id: string
  owner_account_id: string
  created_at: Generated<string>
  updated_at: Generated<string>
}

export type BasketVersionsTable = {
  basket_id: string
  version: number
  name: string
  description: string
  risk_tag: string
  compare_days: number
  default_funding_token_id: string | null
  default_spend_amount: string
  default_slippage_bps: number
  created_at: Generated<string>
  updated_at: Generated<string>
}

export type BasketVersionComponentsTable = {
  basket_id: string
  version: number
  asset_id: string
  weight_bps: number
  sort_order: number
}

export type BasketVersionBenchmarksTable = {
  basket_id: string
  version: number
  benchmark_id: string
  sort_order: number
}

export type BasketOrdersTable = {
  id: string
  basket_id: string
  basket_version: number
  created_at: string
  updated_at: string
  status: string
  intents_account_id: string
  kind: string
  exit_for_order_id: string | null
  funding_token_id: string
  spend_amount: string
  slippage_bps: number
  deposit_type: string
  disclaimer: string
  deposit_tx_hash: string | null
  deposit_submitted_at: string | null
  open_settled_at: string | null
  close_settled_at: string | null
  open_intent_hash: string | null
  close_intent_hash: string | null
  open_tx_hash: string | null
  close_tx_hash: string | null
  open_block_height: number | null
  close_block_height: number | null
  open_block_timestamp: string | null
  close_block_timestamp: string | null
}

export type BasketOrderLegsTable = {
  id: string
  order_id: string
  leg_index: number
  quote_asset_id: string
  destination_asset_id: string
  origin_asset_id: string
  weight_bps: number
  spend_amount: string
  spend_amount_usd: string | null
  estimated_out_amount: string | null
  estimated_out_amount_formatted: string | null
  estimated_out_amount_usd: string | null
  min_out_amount: string | null
  deposit_address: string
  deposit_memo: string | null
  deposit_type: string
  amount_in: string
  amount_in_formatted: string
  min_amount_out: string
  amount_out_formatted: string
  status: string
  updated_at: string | null
  correlation_id: string | null
  signature: string | null
  swap_details: unknown | null
}

export type BenchmarkPricePointsTable = {
  benchmark_id: string
  interval: string
  t: string
  value_usd: string
  source: string
  fetched_at: Generated<string>
}

export type LedgerEntriesTable = {
  event_type: string
  event_id: string
  user_id: string
  intent_hash: string | null
  token_id: string
  delta_base: string
  usd_value_signed: string | null
  usd_value_abs: string | null
  block_timestamp: string
  tx_id: string
  receipt_id: string
  created_at: Generated<string>
}

export type VerifierSyncStateTable = {
  user_id: string
  last_block_timestamp: string | null
  last_event_id: string | null
  updated_at: Generated<string>
}

export type InvestmentViewTable = {
  investment_order_id: string
  intents_account_id: string
  basket_id: string
  investment_created_at: string
  investment_status: string
  open_order_id: string
  close_order_id: string | null
  open_at: string
  close_at: string | null
  open_intent_hash: string | null
  close_intent_hash: string | null
  open_tx_hash: string | null
  close_tx_hash: string | null
  open_block_height: number | null
  close_block_height: number | null
  open_block_timestamp: string | null
  close_block_timestamp: string | null
}

export type AppDatabase = {
  users: UsersTable
  user_identities: UserIdentitiesTable
  login_challenges: LoginChallengesTable
  baskets: BasketsTable
  basket_versions: BasketVersionsTable
  basket_version_components: BasketVersionComponentsTable
  basket_version_benchmarks: BasketVersionBenchmarksTable
  basket_orders: BasketOrdersTable
  basket_order_legs: BasketOrderLegsTable
  benchmark_price_points: BenchmarkPricePointsTable
  ledger_entries: LedgerEntriesTable
  verifier_sync_state: VerifierSyncStateTable
  investment_view: InvestmentViewTable
}

let db: Kysely<AppDatabase> | null = null

function getAppDatabaseUrl(): string {
  const env = getServerEnv()
  if (!env.APP_DATABASE_URL) {
    throw new Error('Missing `APP_DATABASE_URL` (set it in app/.env)')
  }
  return env.APP_DATABASE_URL
}

function splitConnectionStringOptions(databaseUrl: string): {
  connectionString: string
  options?: string
} {
  try {
    const url = new URL(databaseUrl)
    const options = url.searchParams.get('options')?.trim()
    if (!options) return { connectionString: databaseUrl }

    url.searchParams.delete('options')
    return {
      connectionString: url.toString(),
      options,
    }
  } catch {
    return { connectionString: databaseUrl }
  }
}

export function getAppDb(): Kysely<AppDatabase> {
  if (db) return db

  const { connectionString, options } =
    splitConnectionStringOptions(getAppDatabaseUrl())
  const pool = new Pool({
    connectionString,
    // Ensure `options` is passed through even if the runtime/bundler drops query
    // params from APP_DATABASE_URL (common with test ephemeral schemas).
    ...(options ? { options } : {}),
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    application_name: 'bucket::app',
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
