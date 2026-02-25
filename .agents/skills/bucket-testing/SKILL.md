---
name: bucket-testing
description: 'Testing practices for the Bucket app: Vitest unit/integration tests (client + server + DB) and Playwright E2E (mock services + ephemeral DB schema). Use when writing new tests, fixing flaky tests, or updating test harnesses.'
license: MIT
metadata:
  author: bucket
  version: '1.0.0'
---

# Bucket Testing (Vitest + Playwright)

## Scope

Use this skill to:

- Add/update unit tests (client + server)
- Add/update DB-backed tests using ephemeral schemas
- Add/update Playwright E2E smoke tests
- Prevent or fix flakiness

## Commands

- Unit tests: `pnpm test`
- E2E (smoke): `pnpm test:e2e`
- E2E DB suite: `pnpm test:e2e:db`
- Mainnet wallet E2E (opt-in): `pnpm test:e2e:mainnet`

## Vitest patterns

### 1) Default environment

Vitest runs in `jsdom` by default (see `vitest.config.ts`).

Use `@testing-library/react` for component tests.

### 2) Node-only tests (DB/integration)

For tests that require Node APIs or DB access, set the file header:

```ts
// @vitest-environment node
```

Then use the existing ephemeral DB helpers:

- `scripts/db/testDb.ts` (`createEphemeralDatabase`, `dropDatabase`)
- `scripts/db/runMigrations.ts` (`runMigrations`)

This pattern is used in existing `*.db.test.ts` files under `src/server`.

### 3) Mocking external services

- Prefer `vi.mock()` at the module boundary (e.g. `@/server/integrations/oneclick`).
- Validate that mocks match the Zod schemas (otherwise tests pass while prod fails).

## Playwright E2E patterns

### What Playwright spins up

The Playwright configs start:

- mock FastNEAR RPC server (`scripts/fastnear/mock-server.ts`)
- mock solver relay (`scripts/solver-relay/mock-server.ts`)
- mock 1Click (`scripts/oneclick/mock-server.ts`)
- the app server with an **ephemeral Postgres schema** (`scripts/e2e/db/start-server-with-ephemeral-db.ts`)

Configs:

- `playwright.config.ts` → `./e2e` tests
- `playwright.db.config.ts` → `./e2e-db` tests

### Writing stable E2E tests

- Prefer deterministic selectors (data-testid or stable text labels).
- Avoid timing sleeps; wait on visible UI state transitions.
- For order flows, wait until the status reaches terminal states.
- Keep network interactions within the mocked services unless the test is explicitly “mainnet”.

## Discovery questions (multiple choice)

**1) What kind of test do we need?**

- A) Unit test (pure function)
- B) Component test (React)
- C) Server integration test (mock network)
- D) DB test (ephemeral schema)
- E) Full E2E (Playwright)

**2) What dependency is hardest to control?**

- A) 1Click quotes/status
- B) Market data providers
- C) Wallet UX
- D) Postgres state

**3) What should be mocked?**

- A) Mock everything external
- B) Mock only network; keep DB real
- C) Use real mainnet wallets (opt-in config)

## Flaky test checklist

- [ ] Time: freeze time or use deterministic timestamps
- [ ] Randomness: seed or mock UUID/random generators
- [ ] Network: ensure mocked servers respond deterministically
- [ ] DB: start from a clean schema and avoid cross-test coupling
- [ ] UI: wait for state, not for time

## Output contract

Deliver:

- Added/updated tests
- Clear instructions on how to run them locally
- If fixing flakiness: a short root-cause note and the stabilization technique used
