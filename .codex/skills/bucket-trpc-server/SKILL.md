---
name: bucket-trpc-server
description: 'Develop server-side features for the Bucket app: tRPC routers/procedures, input schemas, context/session handling, and service-layer business logic. Use when adding or changing API behavior.'
license: MIT
metadata:
  author: bucket
  version: '1.0.0'
---

# Bucket tRPC Server Development

## Scope

Use this skill to:

- Add or modify tRPC procedures
- Define/extend Zod input schemas
- Implement domain logic in `src/server/services/*`
- Create/store DB-backed state via `src/server/store/*`
- Call external integrations via `src/server/integrations/*`

## Where things go

Source of truth: `src/server/AGENTS.md`.

- **tRPC routes:** `src/server/trpc/routes/<domain>.ts`
- **tRPC schemas:** `src/server/trpc/schemas/*` (Zod)
- **Service layer:** `src/server/services/*` (no tRPC imports)
- **Store layer:** `src/server/store/*` (thin DB repositories)
- **External clients:** `src/server/integrations/*` (API-specific concerns)
- **DB + migrations:** `src/server/db/*` + `src/server/db/migrations/*`

## Procedure design rules

- Validate inputs with Zod schemas (prefer in `trpc/schemas/`).
- Route files should be thin: `.input(schema).query/.mutation(async ({ input, ctx }) => service(input, ctx))`.
- Put business logic in `services/` so it can be tested without tRPC.
- Map errors intentionally:
  - Use `TRPCError` for user-facing error codes/messages.
  - Convert integration errors into stable, typed app errors.

## Important nuance: “queries that write”

Some endpoints are declared as `query` but still write to DB for idempotent syncing/backfill (e.g. `portfolio.getSnapshot`, `orders.pollStatus`).

Guidelines:

- Only do this when it materially improves UX/perf.
- Make writes idempotent and safe under retries.
- Document side effects in code and in `docs/mutations-and-db.md`.

## Skeleton: adding a new procedure

1. Add a Zod schema

`src/server/trpc/schemas/<domain>.ts`

```ts
import { z } from 'zod'

export const ExampleInputSchema = z.object({
  id: z.string().min(1),
})
```

2. Add a service function

`src/server/services/<domain>.ts`

```ts
import { TRPCError } from '@trpc/server'

export async function example(input: { id: string }) {
  // ...domain logic
  if (!input.id) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Missing id' })
  }
  return { ok: true }
}
```

3. Wire it into the router

`src/server/trpc/routes/<domain>.ts`

```ts
import type { TRPCRouterRecord } from '@trpc/server'

import { publicProcedure } from '../init'
import { ExampleInputSchema } from '../schemas/<domain>'
import { example } from '@/server/services/<domain>'

export const domainRouter = {
  example: publicProcedure
    .input(ExampleInputSchema)
    .query(async ({ input }) => {
      return await example(input)
    }),
} satisfies TRPCRouterRecord
```

## Discovery questions (multiple choice)

**1) What kind of endpoint is this?**

- A) Query (read-only)
- B) Mutation (writes)
- C) Query that does idempotent sync/backfill

**2) Auth requirements?**

- A) Public (no session)
- B) Requires authenticated user
- C) Admin-only (if applicable)

**3) Data dependencies?**

- A) App Postgres only
- B) External API only (1Click/CoinGecko/Stooq/...)
- C) Both (needs caching/fallback)

**4) Response contract stability?**

- A) Internal only, can change freely
- B) Public client contract, keep backwards compatibility

**5) Performance profile?**

- A) Fast (<200ms)
- B) May be slow (network calls)
- C) Needs polling/stream-like behavior

## Implementation checklist

- [ ] Inputs validated with Zod
- [ ] No business logic in router file
- [ ] Integration responses parsed/validated (Zod)
- [ ] DB writes are idempotent (if any)
- [ ] `docs/mutations-and-db.md` updated if write paths changed
- [ ] Unit tests added/updated (`pnpm test`)

## Output contract

Deliver:

- Updated router + schema + service code
- Tests for happy-path + at least one error path
- Notes on side effects and migration/backfill (if any)
