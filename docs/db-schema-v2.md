# DB Schema v2 (App Postgres source of truth)

## Short plan

1. Add additive `v2_*` tables (tokens, price points, ledger transactions/entries, order quote/status history) with no destructive changes.
2. Back token metadata from `v2_tokens` and seed/upsert from 1Click `/v0/tokens`.
3. Persist price points into `v2_token_price_points` (CoinGecko primary, optional 1Click snapshot writes), and read historical/last prices from App DB.
4. Append quote/status history during order lifecycle (`confirm`, `exitInvestment`, `pollStatus`).
5. Generate portfolio ledger entries from successful app orders only (idempotent writes into `v2_ledger_transactions` + `v2_ledger_entries`).
6. Cut `portfolio.getSnapshot` and `portfolio.exportHistoryCsv` to read from `v2_ledger_*`.
7. Remove all runtime Pikespeak dependencies and related env config/docs.

## Target schema (additive)

- `v2_tokens`
  - Provider token id (`token_id`) remains the client-facing id.
  - Upserted from 1Click tokens endpoint and optionally patched manually.

- `v2_token_price_points`
  - Time-series price store by token + interval (`1h`/`1d`) + source.
  - Used for latest valuation and historical charts/fallbacks.

- `v2_ledger_transactions`
  - Idempotent ledger transaction header table keyed by (`user_id`, `source`, `source_ref`).
  - Records order/intent linkage and block metadata.

- `v2_ledger_entries`
  - Signed token deltas per transaction (`delta_base` in base units).
  - Optional USD delta for accounting snapshots/export.

- `v2_order_leg_status_events`
  - Append-only status history from 1Click status polling.
  - Stores raw swap details and observed amounts/hash metadata.

- `v2_order_leg_quotes`
  - Append-only quote history with full raw request/response JSON.
  - Keeps dry-run/wet quote history forever.

## Portfolio computation (without Pikespeak)

1. Order lifecycle writes append-only quote/status rows.
2. On successful leg/order transitions, app writes idempotent `v2_ledger_transactions` + `v2_ledger_entries`.
3. Portfolio holdings are computed as `sum(delta_base)` by token from `v2_ledger_entries`.
4. Valuation uses latest `v2_token_price_points` and token decimals from `v2_tokens`.
5. CSV exports are read directly from `v2_ledger_*` tables.

## Scope notes

- Portfolio reflects only orders executed inside this app.
- No multi-wallet linking changes in this migration.
- Existing legacy tables remain online during cutover.
