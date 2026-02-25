---
name: bucket-orders-oneclick
description: 'Implement and maintain the Bucket app order lifecycle (preview → prepare → finalize → deposit submit → status polling) using NEAR Intents 1Click. Use when touching quotes, execution drafts, order persistence, status mapping, or deposit UX.'
license: MIT
metadata:
  author: bucket
  version: '1.0.0'
---

# Bucket Orders + 1Click Execution

## Scope

Use this skill when working on:

- Quote preview (dry)
- Prepared order drafts (wet quote + signing requests)
- Finalizing orders + legs (persisting to Postgres)
- Deposit submission (`/v0/deposit/submit`)
- Polling status (`/v0/status`) and mapping to app statuses
- Writing status/quote history and materializing portfolio ledger rows

If you need chain-specific deposit transaction construction, use the **`near-intents`** skill (already in this repo).

## Key code paths

- tRPC router: `src/server/trpc/routes/orders.ts`
- Input schemas: `src/server/trpc/schemas/orders.ts`
- Lifecycle services:
  - `src/server/services/orderLifecycle.invest.ts`
  - `src/server/services/orderLifecycle.exit.ts`
  - `src/server/services/orderLifecycle.prepared.ts`
  - `src/server/services/orderLifecycle.status.ts`
  - `src/server/services/orderLedger.ts`
- 1Click client: `src/server/integrations/oneclick.ts`

## State model (high level)

- **Prepared draft** (short-lived): stored in `order_execution_drafts` during “prepare” and converted into a persisted order in “finalize”.
- **Order header**: `bucket_orders`
- **Order legs**: `bucket_order_legs`
- **History tables (v2)**:
  - `v2_order_leg_quotes` (append-only quote request/response)
  - `v2_order_leg_status_events` (append-only status snapshots)
- **Portfolio ledger (v2)**:
  - `v2_ledger_transactions`
  - `v2_ledger_entries`

## Integration rules (1Click)

- **`dry: true`** is preview only (no deposit address).
- **`dry: false`** returns deposit details (address/memo). Deposit details are short-lived.
- Poll `GET /v0/status` until terminal: `SUCCESS`, `FAILED`, `REFUNDED`, `INCOMPLETE_DEPOSIT`.
- Optionally call `POST /v0/deposit/submit` after user deposits to speed up processing.

Important: `amountOutUsd` is display-only. Never use it for accounting or correctness.

## Mapping statuses (UX)

Keep the user-facing order state simple and consistent:

- `PENDING_DEPOSIT` → `PROCESSING` → `SUCCESS`
- terminal failures: `FAILED` / `REFUNDED` / `INCOMPLETE_DEPOSIT`

Always show:

- What the current state means
- Any known tx hashes / intent hashes
- Last updated time

## Discovery questions (multiple choice)

**1) Which lifecycle step are we changing?**

- A) Preview (dry quote)
- B) Prepare (wet quote + signing requests)
- C) Finalize (persist order/legs)
- D) Deposit submit
- E) Status polling
- F) Ledger materialization

**2) What kind of order?**

- A) INVEST
- B) EXIT

**3) Execution settings?**

- A) `swapType: EXACT_INPUT` (default for buckets)
- B) `swapType: EXACT_OUTPUT`
- C) Special modes (FLEX_INPUT / ANY_INPUT)

**4) Deposit mode?**

- A) SIMPLE
- B) MEMO (must surface memo requirements in UI)

**5) Where do assets land?**

- A) INTENTS account (default per PRD)
- B) Destination chain wallet (special case)

## Implementation checklist

- [ ] 1Click requests are built from validated inputs (Zod)
- [ ] 1Click responses are parsed/validated (Zod) and null/empty fields handled
- [ ] Prepared drafts have an explicit TTL and are cleaned up
- [ ] Persisted orders include:
  - legs with deposit address/memo
  - raw quote request/response saved to `v2_order_leg_quotes`
- [ ] Polling updates:
  - order + leg status
  - append-only `v2_order_leg_status_events`
  - ledger rows on success (idempotent)
- [ ] Do not rely on provider USD fields for correctness
- [ ] Tests:
  - unit tests for status/quote parsing and mapping
  - integration tests for DB write behavior if touched

## Guardrails

- Never log secrets (API keys, JWT secret). Scrub headers.
- Treat provider payloads as untrusted; validate and handle missing fields.
- Do not introduce “silent” breaking changes to existing tRPC contracts.

## Output contract

Deliver:

- Updated lifecycle/service code + any schema changes
- DB migration/backfill if storage shape changed
- Tests proving:
  - correct status mapping
  - idempotent ledger writes
  - failure/refund handling
