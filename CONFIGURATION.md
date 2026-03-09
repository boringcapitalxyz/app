# Configuration

This document is the source of truth for environment configuration in this repository.

## Trace sources

Variables below were traced from:

- `src/server/env.ts`
- `src/client/env.ts`
- `scripts/`
- `e2e/`
- `deploy/docker-compose.production.yml`

## Env file precedence

### Server runtime (`src/server/env.ts`)

- Reads runtime `process.env` first.
- Then loads `.env.local` and `.env` (in that order) for missing keys only.

### DB scripts (`scripts/db/env.ts`)

- Loads `.env` only (for missing keys).

### Mainnet E2E (`e2e/mainnet/*`)

- `playwright.mainnet.config.ts` loads: `.env` -> `.env.e2e-mainnet` -> `.env.e2e-mainnet.local`.
- Shell-provided env always wins.

## Production profile (`.env.production`)

`deploy/docker-compose.production.yml` sets:

- `NODE_ENV=production`
- `HOST=0.0.0.0`
- `PORT=3000`

All other app/worker variables should come from `.env.production`.

### Core runtime

| Variable                        | Required                    | Notes                                                                                                         |
| ------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `APP_DATABASE_URL`              | Yes                         | Primary Postgres connection for app + workers.                                                                |
| `APP_JWT_SECRET`                | Yes (strongly)              | Session/auth signing secret. If omitted, runtime may use ephemeral secret and invalidate sessions on restart. |
| `APP_PUBLIC_BASE_URL`           | Yes (recommended)           | Canonical public origin used for absolute URLs/metadata.                                                      |
| `ONECLICK_BASE_URL`             | Yes for deposit/order flows | 1Click API base URL.                                                                                          |
| `ONECLICK_API_KEY`              | Optional                    | Needed when provider requires authenticated requests.                                                         |
| `ONECLICK_REFERRAL`             | Optional                    | Referral tag sent to 1Click.                                                                                  |
| `ONECLICK_INTENTS_ACCOUNT`      | Optional (recommended)      | Intents account override (commonly `intents.near`).                                                           |
| `ONECLICK_DEADLINE_MS`          | Optional                    | Quote/order deadline in ms.                                                                                   |
| `ONECLICK_APP_FEE_RECIPIENT`    | Optional                    | Fee recipient for app fee feature.                                                                            |
| `ONECLICK_APP_FEE_BPS`          | Optional                    | Fee bps for app fee feature.                                                                                  |
| `SOLVER_RELAY_BASE_URL`         | Optional                    | Needed for solver-relay-backed intent publication paths.                                                      |
| `SOLVER_RELAY_API_KEY`          | Optional                    | Auth for solver relay.                                                                                        |
| `FASTNEAR_MAINNET_RPC_URL`      | Optional                    | Override FastNear mainnet endpoint.                                                                           |
| `FASTNEAR_ARCHIVAL_RPC_URL`     | Optional                    | Override archival FastNear endpoint.                                                                          |
| `SOLANA_RPC_ENDPOINT`           | Optional                    | Server-side Solana RPC endpoint used by `/api/solana-rpc`.                                                    |
| `COINGECKO_BASE_URL`            | Optional                    | Price metadata base URL.                                                                                      |
| `COINGECKO_PRO_API_KEY`         | Optional                    | CoinGecko Pro key.                                                                                            |
| `LIVE_PRICES_DISABLED`          | Optional                    | Set `1` to disable outbound live price fetching.                                                              |
| `VITE_WALLETCONNECT_PROJECT_ID` | Optional                    | WalletConnect project id exposed to client build/runtime.                                                     |

### BigQuery/indexer integration

| Variable                         | Required | Notes                                          |
| -------------------------------- | -------- | ---------------------------------------------- |
| `BQ_BILLING_PROJECT`             | Optional | Required for BigQuery-backed scripts/features. |
| `BQ_DATA_PROJECT`                | Optional | BigQuery data project.                         |
| `BQ_DATASET`                     | Optional | BigQuery dataset (e.g. `one_click_swap`).      |
| `GOOGLE_APPLICATION_CREDENTIALS` | Optional | Path to service-account JSON file.             |
| `BQ_CREDENTIALS_PATH`            | Optional | Alternative credentials path override.         |

### Data-core fallback integration

| Variable            | Required | Notes                           |
| ------------------- | -------- | ------------------------------- |
| `DB_DATA_CORE_HOST` | Optional | External data-core DB host.     |
| `DB_DATA_CORE_PORT` | Optional | External data-core DB port.     |
| `DB_DATA_USER`      | Optional | External data-core DB user.     |
| `DB_DATA_PASSWORD`  | Optional | External data-core DB password. |
| `DB_DATA_CORE_NAME` | Optional | External data-core DB name.     |

### Worker/log tuning

| Variable                                            | Required | Notes                                    |
| --------------------------------------------------- | -------- | ---------------------------------------- |
| `LOG_LEVEL`                                         | Optional | `pino` log level (default `info`).       |
| `HTTP_SLOW_THRESHOLD_MS`                            | Optional | Slow-request threshold (default `1000`). |
| `ORDERS_STATUS_WORKER_BATCH_LIMIT`                  | Optional | Status worker batch size.                |
| `ORDERS_STATUS_WORKER_CONCURRENCY`                  | Optional | Status worker concurrency.               |
| `ORDERS_STATUS_WORKER_IDLE_SLEEP_MS`                | Optional | Status worker idle loop sleep.           |
| `ORDERS_STATUS_WORKER_MAX_SLEEP_MS`                 | Optional | Status worker max sleep between polls.   |
| `ORDERS_LEDGER_CATCHUP_WORKER_ACCOUNT_BATCH_LIMIT`  | Optional | Ledger catch-up account batch size.      |
| `ORDERS_LEDGER_CATCHUP_WORKER_MAX_ROWS_PER_ACCOUNT` | Optional | Max rows fetched per account.            |
| `ORDERS_LEDGER_CATCHUP_WORKER_CONCURRENCY`          | Optional | Ledger catch-up concurrency.             |
| `ORDERS_LEDGER_CATCHUP_WORKER_IDLE_SLEEP_MS`        | Optional | Ledger catch-up idle sleep.              |
| `ORDERS_LEDGER_CATCHUP_WORKER_BUSY_SLEEP_MS`        | Optional | Ledger catch-up busy sleep.              |

## Local development profile

Recommended local file: `.env` (copy from `.env.example`).

Minimum practical set for full app behavior:

- `APP_DATABASE_URL`
- `ONECLICK_BASE_URL`

Common optional local additions:

- `ONECLICK_API_KEY`
- `VITE_WALLETCONNECT_PROJECT_ID`
- `SOLANA_RPC_ENDPOINT`
- `COINGECKO_*`

## CI profile

Current workflow: `.github/workflows/ci-cd.yml`

Required CI env for integration job:

- `TEST_DATABASE_BASE_URL`
- `APP_DATABASE_URL`

`CI` is provided by GitHub Actions and used by Playwright/reporter logic.

## GitHub Actions secrets

### Public CI/release workflow (`.github/workflows/ci-cd.yml`)

- No custom repository secrets are required for the integration job.
- Release uses the built-in `GITHUB_TOKEN`.

### Production deploy workflow (`.github/workflows/deploy-production.yml`)

Deployment behavior:

- Successful `main` releases deploy to production automatically from the CI workflow after semantic-release publishes a new tag.
- Manual `workflow_dispatch` remains available for redeploying or rolling back a specific branch, tag, or SHA.
- The workflow verifies that the `current` symlink points at the expected release and that the app serves `/static/icons/tokens/nep141%3Adash.omft.near.svg` after restart.

Required repository/environment secrets:

- `PROD_DEPLOY_PATH`
- `SERVER_HOST`
- `SERVER_USER`
- `SSH_PRIVATE_KEY`
- `SERVER_FINGERPRINT`

## Deterministic Playwright E2E profile

Used by `scripts/e2e/db/start-server-with-ephemeral-db.ts`:

- Required at launch: `E2E_VITE_PORT`
- Optional: `E2E_VITE_MODE`, `E2E_VITE_HOST`, `E2E_DB_INFO_PATH`, `PGOPTIONS`

Ephemeral DB helpers also use:

- `TEST_DATABASE_BASE_URL` (or fallback `APP_DATABASE_URL`)
- Optional: `TEST_DATABASE_ADMIN_URL`

## Mainnet Playwright E2E profile (opt-in)

Primary files:

- `.env.e2e-mainnet`
- `.env.e2e-mainnet.local` (local-only, never commit)

Required to run:

- `E2E_MAINNET_ACK=1`
- `E2E_WALLET_PASSWORD`
- At least one enabled wallet track (`E2E_RUN_EVM` / `E2E_RUN_SOL` / `E2E_RUN_NEAR`) with matching extension directory vars (`E2E_EXT_*`) unless auto-downloaded.
- Seed/account vars for enabled tracks (for example `E2E_MM_SEED_PHRASE`, `E2E_PHANTOM_SEED_PHRASE`, optional `E2E_NEAR_*`).

Common optional overrides:

- `E2E_MAX_USDC`, `E2E_DEPOSIT_AMOUNT`, `E2E_SOL_SYMBOL`
- `E2E_EVM_CHAIN_PREFERENCE`
- `PW_MAINNET_PORT`, `PW_PORT`, `PW_HEADLESS`, `PW_MAINNET_INFO_PATH`
- `E2E_DEBUG_PHANTOM`, `E2E_CHROME_PRODVERSION`

## Script-only mock server variables

Used for local/mock tooling only:

- `ONECLICK_MOCK_HOST`, `ONECLICK_MOCK_PORT`
- `SOLVER_RELAY_MOCK_HOST`, `SOLVER_RELAY_MOCK_PORT`
- `FASTNEAR_MOCK_HOST`, `FASTNEAR_MOCK_PORT`, `FASTNEAR_MOCK_BALANCE`

## Security notes

- Never commit real secrets or credential files.
- Keep production secrets in deployment secret stores (not in git).
- Keep `.env.e2e-mainnet.local` local-only; it may include real seed phrases/private keys.
- `GOOGLE_APPLICATION_CREDENTIALS` / `BQ_CREDENTIALS_PATH` should point to local files outside the repository when possible.
