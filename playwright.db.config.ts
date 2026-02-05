import { defineConfig, devices } from '@playwright/test'

const port = Number(process.env.PW_DB_PORT ?? 6545)
const baseURL = `http://127.0.0.1:${port}`
const oneClickPort = Number(process.env.PW_DB_ONECLICK_PORT ?? 3738)
const oneClickBaseURL = `http://127.0.0.1:${oneClickPort}`

export default defineConfig({
  testDir: './e2e-db',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  webServer: [
    {
      command: `ONECLICK_MOCK_PORT=${oneClickPort} pnpm exec tsx scripts/oneclick/mock-server.ts`,
      url: `${oneClickBaseURL}/v0/tokens`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command:
        `ONECLICK_BASE_URL=${oneClickBaseURL} ONECLICK_API_KEY=mock ` +
        `LIVE_PRICES_DISABLED=1 ` +
        `PIKESPEAK_ENV_FILE=/tmp/bucket-pikespeak-disabled.env ` +
        `DB_DATA_CORE_HOST= DB_DATA_USER= DB_DATA_PASSWORD= DB_DATA_CORE_NAME= ` +
        `pnpm exec vite dev --mode dev-db --host 127.0.0.1 --port ${port} --strictPort`,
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
