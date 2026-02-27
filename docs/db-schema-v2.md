# DB Schema v2 (App Postgres Source of Truth)

## Overview

`v2_*` tables replace the prior external-PG dependencies for token metadata, token price history, and portfolio ledgering.

Portfolio scope is intentionally **app-only**: balances/PnL are derived from successful orders executed inside this app, not full wallet history.

## Tables

### `v2_tokens`

- Primary key: `token_id` (provider id from 1Click)
- Core fields: `chain_type`, `decimals`, `symbol`, `name`, `icon_url`, `coingecko_id`, `source`, `updated_at`
- Seed/update path: 1Click `/v0/tokens` upsert (`source='oneclick_tokens'`), plus optional manual rows (`source='manual'`)

### `v2_token_price_points`

- Primary key: `(token_id, interval, t, source)`
- Fields: `price_usd`, `fetched_at`
- Intervals: `1h`, `1d`
- Sources: `coingecko`, `oneclick`, `manual`
- Read pattern: latest/series queries from app DB only (no external price DB fallback)

### `v2_ledger_transactions`

- Primary key: `id`
- Idempotency key: unique `(user_id, source, source_ref)`
- Fields: `occurred_at`, `order_id`, `intent_hash`, `tx_hash`, `block_*`, `is_provisional`, `metadata`
- `source_ref` format for order materialization: `order:<orderId>:leg:<legIndex>`

### `v2_ledger_entries`

- Primary key: `id`
- Unique key: `(ledger_transaction_id, token_id)`
- Fields: `delta_base NUMERIC(78,0)`, optional `delta_usd`, `created_at`
- Semantics: signed token deltas in base units

### `v2_order_leg_status_events`

- Append-only status history keyed by generated `id`
- Fields: `bucket_order_leg_id`, `observed_at`, `status`, `amount_in_base`, `amount_out_base`, `intent_hash`, `tx_hash`, `swap_details`
- Written by `orders:status-worker` when leg status/details change

### `v2_order_leg_quotes`

- Append-only quote history keyed by generated `id`
- Fields: `bucket_order_leg_id`, `quoted_at`, `is_dry_run`, `amount_in_usd`, `amount_out_est_base`, `amount_out_min_base`, `request_json`, `response_json`
- Written during prepared-order finalization (`orders.finalizePreparedOrder`)

## Write Flow

1. `orders.prepareInvest` / `orders.prepareExit` (legacy aliases: `orders.confirm` / `orders.exitInvestment`)

- Persist prepared execution draft in `order_execution_drafts`
- Reserve `investments.pending_order_id` to lock lifecycle state

2. `orders.finalizePreparedOrder`

- Persist order + legs (`bucket_orders`, `bucket_order_legs`)
- Append raw quote request/response rows to `v2_order_leg_quotes`

3. `orders:status-worker`

- Update order/legs status + swap details
- Append status events to `v2_order_leg_status_events`
- On successful legs/orders, upsert idempotent ledger rows into:
  - `v2_ledger_transactions`
  - `v2_ledger_entries`

4. `orders:ledger-catchup-worker`

- Scan SUCCESS order owners and run idempotent order->ledger backfill for missed updates
- Advance per-user cursor in `v2_ledger_sync_state`

5. `portfolio.getSnapshot` / `portfolio.exportHistoryCsv`

- Read snapshot/CSV strictly from `v2_ledger_*` (+ `v2_token_price_points` for valuation)

## Portfolio Computation

1. Load user ledger rows from `v2_ledger_transactions` + `v2_ledger_entries`.
2. Build trade events from signed deltas (stablecoin legs vs asset legs).
3. Compute position quantity/cost basis and realized cash flow from order-derived trades only.
4. Value open positions using latest `v2_token_price_points`.
5. Export history directly from `v2_ledger_*` rows.

## Notes

- Legacy `ledger_entries` / `verifier_sync_state` remain in schema during migration window, but v2 routes/services now use `v2_*` tables.
- Token ids exposed to clients remain provider ids (no new canonical token UUID surface).
- Raw provider quote/status payloads are retained indefinitely in append-only v2 history tables.
- `v2_ledger_transactions.user_id` stays text-typed to match the existing `users(id)` key type in this codebase.
