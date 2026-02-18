# Schema Redesign (Ground-Up) Notes

This doc captures:

- The **current implemented schema** (what exists in Postgres today)
- The **initial design intent** (user table, buckets, orders, etc.)
- A **ground-up redesign proposal** that matches the PRD use case (portfolio accounting + auditability)

## Current Schema (Implemented)

The app Postgres schema (see `src/server/db/appDb.ts`) is:

- `users`
  - `id` (text): canonical app user id (currently the Intents user id)
  - `created_at`, `last_seen_at`
- `user_identities`
  - `user_id` -> `users.id`
  - `(chain_type, address)` unique identity mapping to a user
  - `created_at`, `last_used_at`
- `login_challenges`
  - short-lived challenges for wallet logins (server-side, consumed atomically)
- `buckets`
  - base bucket identity + ownership
  - `owner_account_id` -> `users.id`
- `bucket_versions`
  - versioned metadata (name/description/risk/benchmarks/defaults)
  - `(bucket_id, version)` PK, FK -> `buckets.id`
- `bucket_version_components`
  - versioned bucket components (asset id + weights)
- `bucket_version_benchmarks`
  - versioned benchmark ids + sort order
- `bucket_orders`
  - order header
  - `intents_account_id` -> `users.id`
  - points at `(bucket_id, bucket_version)`
- `bucket_order_legs`
  - one 1Click quote + execution leg per order (deposit address/memo, correlationId/signature, amounts, status)
- `benchmark_price_points`
  - persisted benchmark time series (for BTC/S&P 500 comparisons)
- `ledger_entries`
  - Verifier token-diff ledger entries (synced from Pikespeak for portfolio accounting)
- `verifier_sync_state`
  - per-user cursor for `ledger_entries` sync

Notes:

- Legacy/debug tables were removed by forward migrations (`007_cleanup_unused_schema`).
- `orders.pollStatus` writes back execution details from 1Click status (see `src/server/trpc/routes/orders.ts`).
- `bucket_order_legs.swap_details` stores the latest 1Click `swapDetails` (tx hashes, refund details, etc.) per leg.

## Initial Design (Recalled)

The original architecture we discussed boils down to:

- **User** is the canonical actor.
  - Primary key is the **Intents user id** (derived from chain address + chain type).
  - A user can have multiple **identities** (EVM/Solana/NEAR/Passkey).
- **Bucket catalog** is curated (MVP), but versioned:
  - `buckets` is identity/ownership
  - `bucket_versions` snapshot metadata/config
  - `bucket_version_components` and `bucket_version_benchmarks` are immutable per version
- **Bucket purchase** is a single “Bucket Order” with **N legs**:
  - Each leg is a 1Click quote (dry or wet) with its own deposit details + status
  - App UX shows a single progress indicator but we persist per-leg state
- **Execution model**
  - `dry: true` for preview, `dry: false` for deposit address and signature
  - status polling (`/v0/status`) until terminal: `SUCCESS`, `FAILED`, `REFUNDED`, `INCOMPLETE_DEPOSIT`

## Ground-Up Redesign Proposal (vNext)

The current schema is intentionally minimal for MVP. To match the PRD use case
(exportable history, audit trail, portfolio accounting from Verifier events),
the schema should evolve in these directions:

### 1) Separate Quote vs Execution Data (Order Legs)

Today, we store quote-like and execution-like fields in the same columns.
Ground-up design should explicitly separate:

- Quote request params (what we asked 1Click for)
- Quote response (deposit address, min amounts, signatures)
- Status/execution details (actual in/out, slippage, tx hashes)

Recommended shape:

- `bucket_order_legs`
  - identity: `id`, `order_id`, `leg_index`
  - assets: `origin_asset_id`, `destination_asset_id`
  - deposit: `deposit_address`, `deposit_memo`, `deposit_type`
  - quote: `quote_amount_in`, `quote_min_amount_out`, `quote_amount_out_estimated`, `quote_signature`, `quote_correlation_id`
  - execution: `exec_amount_in`, `exec_amount_out`, `exec_slippage`, `exec_origin_tx_hashes`, `exec_destination_tx_hashes`
  - state: `status`, `updated_at`

### 2) Add an Order/Leg Event Log (Auditability)

We should be able to answer:

- “What happened to this order over time?”
- “What did 1Click return at each poll?”

Add:

- `bucket_order_events`
  - `id` uuid PK
  - `order_id` FK
  - `leg_id` FK nullable
  - `event_at` timestamptz
  - `event_type` (e.g. `ONECLICK_STATUS`, `DEPOSIT_SUBMITTED`, `STATUS_TRANSITION`)
  - `payload` jsonb (raw response or normalized snapshot)

### 3) Model Deposits Explicitly (Optional but Clarifies Edge Cases)

If we support origin-chain deposits and/or per-leg deposits, a first-class
`order_deposits` table avoids overloading `bucket_orders.deposit_tx_hash`.

- `order_deposits`
  - `id` uuid PK
  - `order_id` FK
  - `tx_hash`
  - `submitted_at`
  - `chain_type` / `wallet_address`
  - `payload` jsonb (optional)

### 4) Add Verifier Event Ingestion + Ledger (Portfolio Accounting)

The PRD’s long-term source of truth is on-chain Verifier events. That implies:

- Store raw events (immutable) + parsing status.
- Derive a user/token ledger from them.

Add:

- `verifier_events`
  - `id` bigserial PK (or composite key)
  - `chain` / `network`
  - `tx_hash`, `receipt_id`
  - `emitted_at` (block timestamp)
  - `event_type`
  - `raw_event` jsonb
  - `ingested_at`
- `ledger_entries`
  - `id` bigserial PK
  - `user_id` FK
  - `asset_id`
  - `delta_amount_base` (numeric) and `decimals`
  - `source_type` + `source_id` (order leg, verifier event, manual correction)
  - `occurred_at`

Then:

- Portfolio holdings are `SUM(delta_amount_base)` grouped by `(user_id, asset_id)`.
- Cost basis can be derived from stablecoin outflows and/or swap settlement events.

### 5) Sessions (If We Need Server-Side Revocation)

If the app needs revocable auth:

- `auth_sessions` (id, user_id, issued_at, expires_at, revoked_at, ip, user_agent, jti)

## Migration Strategy (From Current)

Recommended approach: **additive then cutover**, then drop old columns later.

1. Add new columns/tables for quote/execution separation + events.
2. Backfill from existing `bucket_order_legs` data where possible.
3. Update write paths (confirm, submitDepositTx, pollStatus) to write the new fields.
4. Update read paths and UI to prefer new fields.
5. Drop obsolete columns/tables in a later cleanup migration.
