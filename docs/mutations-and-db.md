# Mutations And Database Interactions

This document covers:

- **All TRPC mutations** (and any queries that still write data)
- **All database interactions** (app Postgres + optional external DBs)

## App Postgres (APP_DATABASE_URL)

### Tables (current)

- `users`: canonical app user id (currently `intentsUserId`)
- `user_identities`: maps `(chain_type, address)` to `user_id` (for wallet/passkey linkage)
- `login_challenges`: short-lived login challenges (server-side, consumed atomically)
- `buckets`: bucket ownership + identity (base table)
- `bucket_versions`: versioned bucket metadata + page config
- `bucket_version_components`: versioned bucket components
- `bucket_version_benchmarks`: versioned benchmarks
- `bucket_orders`: order header (links to a bucket version)
- `bucket_order_legs`: per-leg swap/deposit details + 1Click correlation/status
- `benchmark_price_points`: persisted benchmark series (BTC/S&P 500/etc.)
- `ledger_entries`: legacy verifier-token-diff ledger (kept during migration)
- `verifier_sync_state`: legacy verifier cursor (kept during migration)
- `v2_tokens`: app-owned token registry (provider token ids)
- `v2_token_price_points`: app-owned token USD time series
- `v2_ledger_transactions`: portfolio transaction headers (order-derived)
- `v2_ledger_entries`: signed token deltas by transaction
- `v2_order_leg_status_events`: append-only status history from polling
- `v2_order_leg_quotes`: append-only quote request/response history
- `kysely_migration`, `kysely_migration_lock`: Kysely migration bookkeeping

### Write paths (code)

- `users`, `user_identities`
  - `src/server/trpc/routes/auth.ts` (`auth.login`) via `src/server/store/users.ts`
  - `src/server/store/buckets.ts` (`createBucket`) ensures `users` exists for FK integrity
  - `src/server/store/orders.ts` (`upsertMockOrder`) ensures `users` exists for FK integrity
- `login_challenges`
  - `src/server/trpc/routes/auth.ts` (`auth.challenge`, `auth.login`) via `src/server/store/loginChallenges.ts`
- `buckets`, `bucket_versions`, `bucket_version_components`, `bucket_version_benchmarks`
  - `src/server/trpc/routes/buckets.ts` (`buckets.create`) via `src/server/store/buckets.ts`
- `bucket_orders`, `bucket_order_legs`
  - `src/server/trpc/routes/orders.ts` (`orders.prepareInvest`, `orders.prepareExit`, `orders.finalizePreparedOrder`, `orders.submitDepositTx`) via `src/server/services/orderLifecycle.prepared.ts` + `src/server/services/orderLifecycle.status.ts`
- `benchmark_price_points`
  - `src/server/services/marketData.ts` (`getBenchmarkSeries`) best-effort UPSERT when live prices are enabled
- `v2_tokens`, `v2_token_price_points`
  - `src/server/services/tokenRegistry.ts` + `src/server/services/intentsPrices.ts` (1Click token upsert + CoinGecko/1Click price points)
- `v2_order_leg_quotes`
  - `src/server/services/orderLifecycle.prepared.ts` via `src/server/services/orderLedger.ts`
- `v2_order_leg_status_events`, `v2_ledger_transactions`, `v2_ledger_entries`
  - `scripts/orders/status-worker.ts` via `src/server/services/orderLifecycle.status.ts` + `src/server/services/orderLedger.ts`
  - `src/server/trpc/routes/portfolio.ts` (`portfolio.getSnapshot`, `portfolio.exportHistoryCsv`) via `src/server/services/portfolioLedgerSync.ts` (idempotent backfill from successful app orders)

### Read paths (code)

- Bucket reads
  - `src/server/store/buckets.ts`: reads `bucket_versions` + version children (latest or by version)
- Order reads
  - `src/server/store/orders.ts`: reads `bucket_orders` + `bucket_order_legs`
- Portfolio / feed reads
  - `src/server/trpc/routes/portfolio.ts`: reads orders/buckets (through stores/services)
  - `src/server/trpc/routes/feed.ts`: reads orders/buckets (through stores/services)
- `src/server/services/portfolioAccounting.ts`: reads `v2_ledger_transactions` + `v2_ledger_entries` to compute holdings + PnL

## TRPC Procedures That Mutate State

Note: some procedures are implemented as TRPC `mutation`s even if they are “read-like” (e.g. quote preview), because they call external services or represent an action.

### `auth`

- `auth.logout` (mutation)
  - DB: none
  - Side effects: clears session cookie
- `auth.challenge` (mutation)
  - DB: INSERT into `login_challenges` (also prunes expired)
- `auth.login` (mutation)
  - DB: DELETE+RETURNING from `login_challenges` (consume)
  - DB: UPSERT into `users` + `user_identities`
  - Side effects: sets session cookie

### `buckets`

- `buckets.create` (mutation)
  - DB: INSERT into `users` (FK integrity)
  - DB: INSERT into `buckets`, `bucket_versions`, `bucket_version_components`, `bucket_version_benchmarks`

### `orders`

- `orders.preview` (mutation)
  - DB: reads bucket/version tables via services
  - DB writes: none
  - External: 1Click quote (dry-run)
- `orders.prepareInvest` (mutation; legacy alias: `orders.confirm`)
  - DB: reads investment/bucket tables via services
  - DB: INSERT into `order_execution_drafts`; UPDATE `investments.pending_order_id` reservation
  - External: 1Click quote (wet)
- `orders.prepareExit` (mutation; legacy alias: `orders.exitInvestment`)
  - DB: reads existing investment + open order/legs
  - DB: INSERT into `order_execution_drafts`; UPDATE `investments.pending_order_id` reservation
  - External: 1Click quote (wet)
- `orders.finalizePreparedOrder` (mutation)
  - DB: reads and deletes draft in `order_execution_drafts` (transactional)
  - DB: UPSERT into `users`; INSERT into `bucket_orders` + `bucket_order_legs`
  - DB: INSERT into `v2_order_leg_quotes`; confirms `investments.pending_order_id` link
  - External: none
- `orders.submitDepositTx` (mutation)
  - DB: reads order
  - DB: UPSERT updated order/legs state
  - External: 1Click deposit submit
- `orders.pollStatus` (query, read-only)
  - DB: reads order
  - DB writes: none
  - External: none

## Non-TRPC Worker Write Path

- `orders:status-worker` (`scripts/orders/status-worker.ts`)
  - DB: reads non-terminal orders and UPSERTs updated order/legs state via `syncOrderStatusFromProvider`
  - DB: appends `v2_order_leg_status_events`, idempotent ledger materialization (`v2_ledger_transactions`, `v2_ledger_entries`), and investment state transitions
  - External: 1Click status polling

### `deposit`

- `deposit.quote` (mutation)
  - DB: none (app DB)
  - External: 1Click quote (wet) + status polling

### `intents`

- `intents.publishSignedIntents` (mutation)
  - DB: none
  - External: solver-relay publish
- `intents.publishIntents` (mutation)
  - DB: none
  - External: solver-relay publish

### `portfolio`

Note: `portfolio.getSnapshot` is a TRPC query, but it **writes** to Postgres by backfilling order-derived ledger rows.

- `portfolio.getSnapshot` (query but writes)
  - DB: INSERT/UPSERT into `v2_ledger_transactions`, `v2_ledger_entries` (idempotent by source ref)
  - DB: SELECT from `v2_ledger_*` + `v2_token_price_points` for holdings/PnL
- `portfolio.exportHistoryCsv` (mutation but also syncs)
  - DB: INSERT/UPSERT into `v2_ledger_transactions`, `v2_ledger_entries` (idempotent by source ref)
  - DB: SELECT from `v2_ledger_*` to build CSV rows

## E2E Test Database (Playwright)

E2E DB uses local Postgres and creates an ephemeral **schema** per run when the DB user cannot `CREATE DATABASE`.

- Harness: `scripts/e2e/db/start-server-with-ephemeral-db.ts`
- Helpers: `scripts/db/testDb.ts`, `scripts/db/runMigrations.ts`
- Cleanup: `pnpm db:prune:ephemeral` (drops stale `bucket_pw_*` / `debug_pw_*` schemas)
