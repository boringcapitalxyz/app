---
name: bucket-portfolio-ledger
description: 'Implement portfolio ledgering, holdings, cost basis, and PnL for the Bucket app using the v2 ledger tables. Use when changing portfolio snapshot logic, CSV exports, ledger sync/backfill, or accounting rules.'
license: MIT
metadata:
  author: bucket
  version: '1.0.0'
---

# Bucket Portfolio Ledger + PnL

## Scope

Use this skill for:

- Ledger materialization from successful app orders
- Portfolio snapshots (holdings + simple PnL)
- Cost basis rules (average cost)
- CSV history export
- Any change to `v2_ledger_*` tables or accounting logic

## Source of truth docs

- PRD: `PRD.md` (PnL/benchmarks requirements)
- DB schema v2: `docs/db-schema-v2.md`
- Mutations + DB: `docs/mutations-and-db.md`

## Key code paths

- tRPC: `src/server/trpc/routes/portfolio.ts`
- Ledger sync (idempotent): `src/server/services/portfolioLedgerSync.ts`
- Ledger from orders: `src/server/services/orderLedger.ts`
- Accounting snapshot: `src/server/services/portfolioAccounting.ts`
- PnL helpers: `src/server/services/pnl.shared.ts`, `src/client/ui/lib/pnlDisplay.ts`

## Ledger model (v2)

- `v2_ledger_transactions`
  - unique: `(user_id, source, source_ref)`
  - holds occurred_at + refs (order_id, intent_hash, tx_hash)
- `v2_ledger_entries`
  - signed deltas per token per transaction
  - base units are `numeric(78,0)`

### Idempotency

Ledger writes must be safe under:

- repeated polling
- repeated portfolio snapshot calls
- retries/timeouts

## Snapshot computation rules (current intent)

- Portfolio scope is **app-only**: derived from app orders executed inside this app, not full wallet history.
- Compute holdings from signed deltas.
- Compute average cost basis (not per-lot accounting).
- Value open positions using the latest mark prices from `v2_token_price_points` (via `priceSnapshot` service).

Important: provider USD fields in quotes/status are display-only and must not be used for accounting correctness.

## “Query that writes” nuance

`portfolio.getSnapshot` runs a best-effort ledger sync first, then returns the computed snapshot.

Guidelines:

- Keep syncing idempotent.
- Bound work (limits) to avoid unbounded query time.
- If syncing fails, decide whether to fail hard or return stale results (document the choice).

## Discovery questions (multiple choice)

**1) What output are we changing?**

- A) Holdings only
- B) Cost basis only
- C) PnL only
- D) CSV export only
- E) Underlying ledger events

**2) Accounting method?**

- A) Keep average cost basis (current)
- B) Add realized PnL tracking
- C) Add per-lot FIFO/LIFO (non-goal for MVP)

**3) Valuation source?**

- A) Latest `v2_token_price_points`
- B) Add fallback providers
- C) Add caching/refresh cadence changes

**4) Time/window needs?**

- A) Point-in-time snapshot only
- B) Add historical series
- C) Export larger history (performance considerations)

## Implementation checklist

- [ ] Ledger sync remains idempotent
- [ ] Uses base units (`numeric(78,0)`) and correct decimals
- [ ] Stablecoin handling is explicit (e.g. USDC/USDT)
- [ ] No reliance on provider USD display fields for correctness
- [ ] Snapshot includes an `asOf` time and shows price freshness
- [ ] CSV output is properly escaped and filename-safe
- [ ] Tests cover:
  - parsing bigints
  - stablecoin trade inference
  - at least one BUY and one SELL flow

## Guardrails

- Do not silently change accounting semantics without updating PRD/docs.
- Keep performance in mind: prefer bounded queries and indexed access paths.

## Output contract

Deliver:

- Updated accounting logic + any ledger write changes
- DB migration/backfill if schema changed
- Unit tests for the changed rules
- Update `docs/db-schema-v2.md` and `docs/mutations-and-db.md` as needed
