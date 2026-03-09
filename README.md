# boring-capital

`boring-capital` is an open-source web app for building and tracking crypto
buckets with terminal-style UI, portfolio tracking, and multi-chain deposit and
execution flows powered by NEAR Intents 1Click.

## Key features

- Curated bucket discovery and allocation flows
- Multi-chain deposit and order lifecycle integration (1Click)
- Portfolio, feed, and leaderboard views
- Server-side market/benchmark and ledger processing workers
- Deterministic local E2E and optional mainnet wallet E2E

## High-level architecture

- Client: TanStack Start + TanStack Router (`src/routes`, `src/client`)
- API/runtime: tRPC server + service layer (`src/server/trpc`, `src/server/services`)
- Data: Postgres + Kysely (`src/server/db`, `scripts/db`)
- Integrations: NEAR Intents, market data providers, chain RPCs (`src/server/integrations`)
- Workers: order status and ledger catch-up (`scripts/orders`, built into `.output/workers`)

## Repo layout

- `src/client/` - frontend features and UI primitives
- `src/routes/` - route files (client + API routes)
- `src/server/` - server env, integrations, services, tRPC routers
- `scripts/` - DB scripts, workers, build and E2E helpers
- `e2e/` - Playwright suites (deterministic and mainnet)
- `deploy/` - production Docker Compose deployment assets
- `docs/` - architecture, DB, and open-source readiness docs

## Local setup

1. Install dependencies:
   ```bash
   pnpm install
   ```
2. Create local environment file:
   ```bash
   cp .env.example .env
   ```
3. Start local DB schema (recommended for DB-backed routes):
   ```bash
   pnpm db:setup
   ```
4. Start development server:
   ```bash
   pnpm dev
   ```

`pnpm dev` runs `scripts/dev.sh`, which writes:

- `tmp/dev.port`
- `tmp/dev.pid`
- `tmp/dev.log`

## Postgres setup

Use a local Postgres instance and set `APP_DATABASE_URL` in `.env`, then run:

```bash
pnpm db:create
pnpm db:migrate
pnpm db:setup
```

For test harnesses and ephemeral schemas, see `scripts/db/` and `pnpm db:prune:ephemeral`.

## Environment variables

- Local/dev/CI/prod/mainnet E2E configuration: `CONFIGURATION.md`
- Production template: `.env.production.example`
- Baseline local template: `.env.example`

## Testing and quality commands

```bash
pnpm check
pnpm exec tsc --noEmit
pnpm test
pnpm build
pnpm test:e2e
```

Optional mainnet wallet E2E:

```bash
pnpm test:e2e:mainnet
```

## Mainnet E2E safety warning

Mainnet E2E uses real wallets and can submit real transactions. Use burner
accounts only, fund minimally, and review `e2e/mainnet/README.md` before
running.

## Release and deployment overview

- Public CI + semantic release workflow: `.github/workflows/ci-cd.yml`
- Automatic production deployment after semantic-release publishes from CI: `.github/workflows/ci-cd.yml` -> `.github/workflows/deploy-production.yml`
- Manual production redeploy / rollback by ref: `.github/workflows/deploy-production.yml`
- Production runtime topology: `deploy/docker-compose.production.yml`
- Required deploy secrets and runtime env vars: `CONFIGURATION.md`

## Support and security

- Support: `SUPPORT.md` (`gm@pysr.xyz`)
- Security reporting: `SECURITY.md` (`gm@pysr.xyz`)
- Contributions: `CONTRIBUTING.md`
- Community standards: `CODE_OF_CONDUCT.md`

## License

MIT. See `LICENSE`.
