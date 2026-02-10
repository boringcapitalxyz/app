import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { defineConfig, devices } from '@playwright/test'

import { loadDotenvFiles } from './fixtures/dotenv'
import { sessionPath } from './fixtures/session'
import { requireMainnetAck } from './fixtures/walletExtensions'

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
)

loadDotenvFiles([
  path.join(repoRoot, '.env'),
  path.join(repoRoot, '.env.e2e-mainnet'),
  path.join(repoRoot, '.env.e2e-mainnet.local'),
])
requireMainnetAck()

const port = Number(process.env.PW_MAINNET_PORT ?? process.env.PW_PORT ?? 6544)
const baseURL = `http://127.0.0.1:${port}`
const dbInfoPath =
  process.env.PW_MAINNET_INFO_PATH ??
  `/tmp/bucket-playwright-e2e-mainnet-${port}.json`

process.env.E2E_DB_INFO_PATH = dbInfoPath

export default defineConfig({
  timeout: 180_000,
  testDir: './specs',
  outputDir: sessionPath('playwright-output'),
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
      command:
        `E2E_VITE_MODE=e2e-mainnet E2E_VITE_HOST=127.0.0.1 E2E_VITE_PORT=${port} ` +
        `E2E_DB_INFO_PATH=${dbInfoPath} ` +
        `pnpm exec tsx scripts/e2e/db/start-server-with-ephemeral-db.ts`,
      cwd: repoRoot,
      url: `${baseURL}/buckets/left-curve`,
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
