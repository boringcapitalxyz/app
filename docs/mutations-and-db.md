# Mutations And Database Interactions

This document covers:

- **All TRPC mutations** (and any queries that still write data)
- **All database interactions** (app Postgres + optional external DBs)

## App Postgres (APP_DATABASE_URL)

### Tables (current)

- `users`: canonical app user id (currently `intentsUserId`)
- `user_identities`: maps `(chain_type, address)` to `user_id` (for wallet/passkey linkage)
- `login_challenges`: short-lived login challenges (server-side, consumed atomically)
- `baskets`: basket ownership + identity (base table)
- `basket_versions`: versioned basket metadata + page config
- `basket_version_components`: versioned basket components
- `basket_version_benchmarks`: versioned benchmarks
- `basket_orders`: order header (links to a basket version)
- `basket_order_legs`: per-leg swap/deposit details + 1Click correlation/status
- `benchmark_price_points`: persisted benchmark series (BTC/S&P 500/etc.)
- `ledger_entries`: indexed Verifier token diffs per user (portfolio accounting)
- `verifier_sync_state`: per-user cursor for `ledger_entries` sync
- `kysely_migration`, `kysely_migration_lock`: Kysely migration bookkeeping

### Write paths (code)

- `users`, `user_identities`
  - `src/server/trpc/routes/auth.ts` (`auth.login`) via `src/server/store/users.ts`
  - `src/server/store/baskets.ts` (`createBasket`) ensures `users` exists for FK integrity
  - `src/server/store/orders.ts` (`upsertMockOrder`) ensures `users` exists for FK integrity
- `login_challenges`
  - `src/server/trpc/routes/auth.ts` (`auth.challenge`, `auth.login`) via `src/server/store/loginChallenges.ts`
- `baskets`, `basket_versions`, `basket_version_components`, `basket_version_benchmarks`
  - `src/server/trpc/routes/baskets.ts` (`baskets.create`) via `src/server/store/baskets.ts`
- `basket_orders`, `basket_order_legs`
  - `src/server/trpc/routes/orders.ts` (`orders.confirm`, `orders.exitInvestment`, `orders.submitDepositTx`, `orders.pollStatus`) via `src/server/store/orders.ts`
- `benchmark_price_points`
  - `src/server/services/marketData.ts` (`getBenchmarkSeries`) best-effort UPSERT when live prices are enabled
- `ledger_entries`, `verifier_sync_state`
  - `src/server/trpc/routes/portfolio.ts` (`portfolio.getSnapshot`, `portfolio.exportHistoryCsv`) via `src/server/services/portfolioLedgerSync.ts`

### Read paths (code)

- Basket reads
  - `src/server/store/baskets.ts`: reads `basket_versions` + version children (latest or by version)
- Order reads
  - `src/server/store/orders.ts`: reads `basket_orders` + `basket_order_legs`
- Portfolio / feed reads
  - `src/server/trpc/routes/portfolio.ts`: reads orders/baskets (through stores/services)
  - `src/server/trpc/routes/feed.ts`: reads orders/baskets (through stores/services)
  - `src/server/services/portfolioAccounting.ts`: reads `ledger_entries` to compute holdings + PnL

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

### `baskets`

- `baskets.create` (mutation)
  - DB: INSERT into `users` (FK integrity)
  - DB: INSERT into `baskets`, `basket_versions`, `basket_version_components`, `basket_version_benchmarks`

### `orders`

- `orders.preview` (mutation)
  - DB: reads basket/version tables via services
  - DB writes: none
  - External: 1Click quote (dry-run)
- `orders.confirm` (mutation)
  - DB: UPSERT into `users` (FK integrity)
  - DB: UPSERT into `basket_orders` + `basket_order_legs`
  - External: 1Click quote (wet)
- `orders.exitInvestment` (mutation)
  - DB: reads existing `basket_orders` + `basket_order_legs`
  - DB: UPSERT into `users` (FK integrity)
  - DB: UPSERT new exit order into `basket_orders` + `basket_order_legs`
  - External: 1Click quote (wet)
- `orders.submitDepositTx` (mutation)
  - DB: reads order
  - DB: UPSERT updated order/legs state
  - External: 1Click deposit submit
- `orders.pollStatus` (query but writes)
  - DB: reads order
  - DB: UPSERT updated order/legs state (status transitions + executed amounts)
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

Note: `portfolio.getSnapshot` is a TRPC query, but it **writes** to Postgres by syncing verifier data.

- `portfolio.getSnapshot` (query but writes)
  - DB: INSERT into `ledger_entries` (idempotent)
  - DB: UPSERT into `verifier_sync_state`
  - External: optional Pikespeak DB read (token diffs)
- `portfolio.exportHistoryCsv` (mutation but also syncs)
  - DB: INSERT into `ledger_entries` (idempotent)
  - DB: UPSERT into `verifier_sync_state`
  - DB: SELECT from `ledger_entries` to build a CSV

## Optional External Databases

### Pikespeak (read-only, optional)

- Config: `DB_DATA_*` / `PIKESPEAK_ENV_FILE`
- Code: `src/server/db/pikespeak.ts` + `src/server/services/tokenMetadata.ts`
- Reads:
  - `silver.intent_token_metadata` (token symbol/icon)
  - `gold.intent_token_diff` (verifier token diffs for portfolio ledger sync)
  - `gold.px_asset_price` (price series fallback for market data)

## E2E Test Database (Playwright)

E2E DB uses local Postgres and creates an ephemeral **schema** per run when the DB user cannot `CREATE DATABASE`.

- Harness: `scripts/e2e/db/start-server-with-ephemeral-db.ts`
- Helpers: `scripts/db/testDb.ts`, `scripts/db/runMigrations.ts`
- Cleanup: `pnpm db:prune:ephemeral` (drops stale `bucket_pw_*` / `debug_pw_*` schemas)
