import { defineConfig, devices } from '@playwright/test'

const port = Number(process.env.PW_PORT ?? 6543)
const baseURL = `http://127.0.0.1:${port}`
const oneClickPort = Number(process.env.PW_ONECLICK_PORT ?? 3737)
const oneClickBaseURL = `http://127.0.0.1:${oneClickPort}`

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
      command: `ONECLICK_MOCK_PORT=${oneClickPort} pnpm exec tsx scripts/oneclick/mock-server.ts`,
      url: `${oneClickBaseURL}/v0/tokens`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command:
        `ONECLICK_BASE_URL=${oneClickBaseURL} ONECLICK_API_KEY=mock ` +
        `pnpm exec vite dev --mode e2e --host 127.0.0.1 --port ${port} --strictPort`,
      url: baseURL,
      reuseExistingServer: !process.env.CI,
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
