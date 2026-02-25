---
name: bucket-app
description: 'End-to-end development guide for the Crypto Bucket Builder app (TanStack Start + tRPC + Postgres + 1Click). Use for new features, refactors, bug fixes, and when coordinating work across UI, API, DB, and indexer/market data.'
license: MIT
metadata:
  author: bucket
  version: '1.0.0'
---

# Bucket App Development

## What this app is

A "Crypto Bucket Builder" that lets users pick a curated bucket (e.g. BTC 70% / ETH 30%), execute a one-confirmation multi-leg swap via NEAR Intents **1Click**, and track holdings + simple PnL vs benchmarks.

## Architecture map

**Frontend**

- TanStack Start + TanStack Router (file-based routes): `src/routes/*`
- Feature code: `src/client/features/*`
- Shared terminal UI primitives + tokens: `src/client/ui/*` + `src/styles.css`

**Backend (in the same repo/runtime)**

- tRPC API: `src/server/trpc/*`
- Domain logic: `src/server/services/*`
- External API clients: `src/server/integrations/*` (1Click, CoinGecko, Stooq, FastNEAR, ...)
- Persistence layer: `src/server/store/*` + `src/server/db/*` (Kysely + Postgres)

**Data**

- App Postgres is the source of truth for app orders + portfolio ledger (see `docs/db-schema-v2.md`).

## Golden rules (do these by default)

- **Terminal UI only**: black/white monospace, 1px borders, no shadows/gradients, Tailwind tokens `ink/paper/muted`, shared `t-*` classes. (See `AGENTS.md`.)
- **Keep route files thin**: `src/routes/*` should mostly wire params/loaders and render a feature page from `src/client/features/*`.
- **Validate all boundaries**: Zod for tRPC inputs and for parsing external API responses.
- **Idempotent writes**: portfolio sync/backfills and order materialization must be safe to run multiple times.
- **Never use `amountOutUsd` for business logic** (display-only per PRD).
- **Always leave the repo green**: `pnpm check` + `pnpm test` (and e2e if touched) before calling work “done”.

## Local development workflow

1. Install deps

```bash
pnpm install
```

2. Set env

```bash
cp .env.example .env
# Optional: ONECLICK_API_KEY for live quotes
# Optional (recommended): APP_DATABASE_URL for local Postgres
```

3. (Optional) Setup local Postgres

```bash
pnpm db:setup
```

4. Run dev server

```bash
pnpm dev
```

Notes:

- `pnpm dev` runs `scripts/dev.sh` which picks a deterministic port, writes `tmp/dev.port`, and tails `tmp/dev.log`.

## Common commands

- Lint/format: `pnpm check`
- Unit tests: `pnpm test`
- E2E (smoke): `pnpm test:e2e`
- E2E with ephemeral DB schema: `pnpm test:e2e:db`
- DB migrations: `pnpm db:migrate`

## If requirements are unclear, ask these (multiple choice)

**1) What are you changing?**

- A) UI only
- B) API only
- C) DB schema / migrations
- D) Order execution / 1Click integration
- E) Portfolio/PnL/benchmarks
- F) Tests / QA
- G) Release / CI

**2) What environment must it work in?**

- A) Local dev only
- B) Preview build (`pnpm build` + `pnpm preview`)
- C) Production
- D) E2E DB harness (`pnpm test:e2e:db`)
- E) Mainnet wallet E2E (`pnpm test:e2e:mainnet`)

**3) Do we need backwards compatibility?**

- A) No, can be breaking
- B) Yes, keep old API surface temporarily (like `orders.confirm`)
- C) Yes, data migrations/backfills required

## Skill index

Use the specialized skills when working in these areas:

- `bucket-frontend-terminal-ui` — add/modify pages, feature modules, terminal UI primitives
- `bucket-trpc-server` — add/modify tRPC routes, schemas, context, error contracts
- `bucket-db-kysely` — migrations, backfills, DB testing harness
- `bucket-orders-oneclick` — quote/prepare/finalize/status flows and persistence
- `bucket-portfolio-ledger` — v2 ledger sync, holdings/cost basis/PnL, CSV export
- `bucket-market-data` — token registry, prices, benchmark series, provider fallback
- `bucket-testing` — Vitest + Playwright patterns, mock servers, flaky-test prevention
- `bucket-release-quality` — conventional commits, semantic-release, pre-commit hooks

## Output contract

When completing a development task, produce:

1. What changed (high-level)
2. Files touched (by area)
3. DB changes (if any): migration + backfill + rollback notes
4. Test coverage: what you ran + what was added
5. Risk notes (what could break) + mitigation
