# Server Directory Structure

This document defines the organization of `src/server/`. Follow these conventions when adding new code.

## Directory Layout

```
src/server/
├── db/              # Database clients and queries
├── integrations/    # External API clients (1Click, CoinGecko, etc.)
├── lib/             # Low-level utilities (http, cache)
├── mocks/           # Mock data for development/testing
├── services/        # Business logic and domain operations
├── store/           # DB-backed persistence layer (repositories)
├── trpc/            # tRPC router and procedures
│   ├── routes/      # Domain-based route files
│   ├── init.ts      # tRPC initialization
│   ├── context.ts   # Request context
│   └── router.ts    # Router composition only
├── utils/           # Server-specific helpers
└── env.ts           # Environment configuration
```

## Rules

### trpc/routes/

- One file per domain: `buckets.ts`, `orders.ts`, `portfolio.ts`, `wallet.ts`
- Each file exports a single router using `satisfies TRPCRouterRecord`
- Import `publicProcedure` from `../init`
- Keep `router.ts` as slim composition only (~20 lines)

### services/

- Business logic that may be shared across routes
- No direct tRPC dependencies
- Example: `fundingTokens.ts`, `orders.ts`, `wallet.ts`, `marketData.ts`

### integrations/

- External API clients only
- One file per external service
- Handle API-specific error mapping here
- Example: `oneclick.ts`, `coingecko.ts`, `fastnear.ts`

### lib/

- Generic utilities with no business logic
- Example: `http.ts` (fetch wrapper), `cache.ts`

### utils/

- Server-specific helpers that don't fit elsewhere
- Example: `oneclick.ts` (config helpers), `rpc.ts`

### mocks/

- Static mock data for development
- Used when external services are not configured

### store/

- DB-backed "store" functions (thin repositories) implemented via `getAppDb()` / Kysely.
- Keep serialization/parsing close to the DB layer (e.g. JSON columns, date parsing).
- Avoid business logic here; put that in `services/`.

### db/

- Database connection and query functions
- Keep queries close to the data layer

## Import Order

1. External packages (`@trpc/server`, `zod`)
2. Type imports (`import type { ... }`)
3. Internal imports by layer:
   - `../init` (tRPC)
   - `@/server/services/`
   - `@/server/integrations/`
   - `@/server/utils/`
   - `@/server/mocks/`
   - `@/server/store/`

## Adding a New Route

1. Create `src/server/trpc/routes/{domain}.ts`
2. Export router as `{domain}Router`
3. Add export to `routes/index.ts`
4. Add to composition in `router.ts`
