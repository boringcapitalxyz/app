---
name: bucket-db-kysely
description: 'Work with the Bucket app Postgres database using Kysely: create migrations, evolve the v2 portfolio schema, write backfills, and use the test/ephemeral DB harness. Use when changing tables, indexes, or DB-backed behavior.'
license: MIT
metadata:
  author: bucket
  version: '1.0.0'
---

# Bucket DB + Kysely

## Scope

Use this skill when you need to:

- Add/alter tables or indexes
- Create Kysely migrations (`src/server/db/migrations/*`)
- Update DB types (`src/server/db/appDb.ts`)
- Write backfills (`scripts/db/backfill-*.ts`)
- Run migrations in local dev or Playwright’s ephemeral DB schema

## Source of truth docs

- DB schema v2: `docs/db-schema-v2.md`
- Mutations + DB interactions: `docs/mutations-and-db.md`

## Key files

- DB client + typed tables: `src/server/db/appDb.ts`
- Migrations: `src/server/db/migrations/*.ts`
- Migration runner: `scripts/db/migrate.ts`, `scripts/db/runMigrations.ts`
- DB setup: `scripts/db/setup.ts`
- E2E DB harness: `scripts/e2e/db/start-server-with-ephemeral-db.ts`

## Migration rules

- Create a new numbered migration file in `src/server/db/migrations/` (keep the numeric prefix monotonic).
- Use Kysely schema builder where possible; use `sql` for constraints/indexes when needed.
- Always implement **both** `up` and `down`.
- Keep migrations deterministic and safe to run once.

### Data types conventions

- Token base units: `numeric(78,0)` (stored as strings in TS).
- USD prices: `numeric(30,10)`.
- Timestamps: `timestamptz`.
- Prefer explicit CHECK constraints for enums (see existing migrations).

### Don’t forget to update Kysely types

If you add/change a table/column, update `src/server/db/appDb.ts` so queries remain type-safe.

## Standard workflow

1. Add migration

- Create `src/server/db/migrations/NNN_<name>.ts`
- Implement `up` and `down`

2. Run it locally

```bash
pnpm db:migrate
```

3. If new DB behavior needs existing rows updated

- Write a backfill script in `scripts/db/backfill-*.ts`
- Make it idempotent
- Run it locally and in CI workflows as appropriate

4. Update docs

- If write paths changed: update `docs/mutations-and-db.md`
- If schema v2 changed: update `docs/db-schema-v2.md`

## Discovery questions (multiple choice)

**1) What kind of DB change?**

- A) New table
- B) Add/remove/rename columns
- C) New constraint / enum check
- D) Indexing/performance only
- E) Data backfill / migration window

**2) Data volume expectations?**

- A) Small (<10k rows)
- B) Medium (10k–1M)
- C) Large (1M+)

**3) Migration safety requirements?**

- A) Can take downtime
- B) Must be online (no long locks)
- C) Two-phase (add new columns first, backfill, then cutover)

**4) Rollback needs?**

- A) Rollback not needed
- B) Rollback must be clean (implement `down` fully)
- C) Rollback via feature flag / dual-write

## Testing DB changes

- Unit/integration tests: `pnpm test`
- E2E with ephemeral schema: `pnpm test:e2e:db`
- Prune stale schemas (if needed): `pnpm db:prune:ephemeral`

## Guardrails

- Avoid using `amountOutUsd` or provider USD display values for accounting.
- Keep ledger writes idempotent (`v2_ledger_transactions` unique key: `(user_id, source, source_ref)`).
- Prefer append-only history tables for provider payloads (`v2_order_leg_quotes`, `v2_order_leg_status_events`).

## Output contract

Deliver:

- Migration file(s) + updated `appDb.ts` types
- Backfill script (if required) + how/when to run it
- Updated docs for schema/write-path changes
- Tests (or clear justification if tests aren’t feasible)
