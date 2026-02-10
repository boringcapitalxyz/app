import { defineConfig, devices } from '@playwright/test'

const port = Number(process.env.PW_PORT ?? 6544)
const baseURL = `http://127.0.0.1:${port}`
const oneClickPort = Number(process.env.PW_ONECLICK_PORT ?? 3737)
const oneClickBaseURL = `http://127.0.0.1:${oneClickPort}`
const fastNearPort = Number(process.env.PW_FASTNEAR_PORT ?? 3949)
const fastNearBaseURL = `http://127.0.0.1:${fastNearPort}`
const solverRelayPort = Number(process.env.PW_SOLVER_RELAY_PORT ?? 5757)
const solverRelayBaseURL = `http://127.0.0.1:${solverRelayPort}`
const dbInfoPath =
  process.env.PW_E2E_INFO_PATH ?? `/tmp/bucket-playwright-e2e-${port}.json`

process.env.E2E_DB_INFO_PATH = dbInfoPath

export default defineConfig({
  testDir: './e2e',
  testIgnore: ['**/mainnet/**'],
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  webServer: [
    {
      command: `FASTNEAR_MOCK_PORT=${fastNearPort} pnpm exec tsx scripts/fastnear/mock-server.ts`,
      url: `${fastNearBaseURL}/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: `SOLVER_RELAY_MOCK_PORT=${solverRelayPort} pnpm exec tsx scripts/solver-relay/mock-server.ts`,
      url: `${solverRelayBaseURL}/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: `ONECLICK_MOCK_PORT=${oneClickPort} pnpm exec tsx scripts/oneclick/mock-server.ts`,
      url: `${oneClickBaseURL}/v0/tokens`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command:
        `ONECLICK_BASE_URL=${oneClickBaseURL} ONECLICK_API_KEY=mock ` +
        `FASTNEAR_MAINNET_RPC_URL=${fastNearBaseURL} FASTNEAR_ARCHIVAL_RPC_URL=${fastNearBaseURL} ` +
        `SOLVER_RELAY_BASE_URL=${solverRelayBaseURL} SOLVER_RELAY_API_KEY=mock ` +
        `LIVE_PRICES_DISABLED=1 ` +
        `E2E_VITE_MODE=e2e E2E_VITE_HOST=127.0.0.1 E2E_VITE_PORT=${port} ` +
        `E2E_DB_INFO_PATH=${dbInfoPath} ` +
        `pnpm exec tsx scripts/e2e/db/start-server-with-ephemeral-db.ts`,
      url: baseURL,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
})
