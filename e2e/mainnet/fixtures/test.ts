import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { test as base, expect as baseExpect, chromium } from '@playwright/test'

import { loadDotenvFiles } from './dotenv'
import {
  getExtensionLoadArgs,
  getWalletExtensionDirs,
  requireMainnetAck,
} from './walletExtensions'

import type { BrowserContext, Page } from '@playwright/test'

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
)
const userDataDir = path.join(repoRoot, 'playwright', '.user-data-mainnet')

loadDotenvFiles([
  path.join(repoRoot, '.env.e2e-mainnet'),
  path.join(repoRoot, '.env.e2e-mainnet.local'),
])

requireMainnetAck()

const port = Number(process.env.PW_MAINNET_PORT ?? process.env.PW_PORT ?? 6544)
const baseURL = `http://127.0.0.1:${port}`
const useChromeNewHeadless =
  (process.env.PW_HEADLESS ?? '').trim() === '1' || !process.env.DISPLAY

export const expect = baseExpect

export const test = base.extend<{
  persistentContext: BrowserContext
  context: BrowserContext
  page: Page
}>({
  persistentContext: [
    async (_fixtures, use) => {
      fs.mkdirSync(userDataDir, { recursive: true })

      const dirs = getWalletExtensionDirs()
      const persistentContext = await chromium.launchPersistentContext(
        userDataDir,
        {
          // Extensions require a "headful" browser, but CI environments often
          // lack an X server. Chrome's `--headless=new` keeps extension support
          // while avoiding the X11 dependency.
          headless: false,
          ignoreDefaultArgs: [
            '--disable-extensions',
            '--disable-component-extensions-with-background-pages',
          ],
          args: [
            ...getExtensionLoadArgs(dirs),
            ...(useChromeNewHeadless ? ['--headless=new'] : []),
            '--no-default-browser-check',
            '--no-first-run',
            '--disable-popup-blocking',
          ],
          baseURL,
          viewport: { width: 1280, height: 720 },
        },
      )

      await use(persistentContext)
      await persistentContext.close()
    },
    { scope: 'worker' },
  ],

  context: async ({ persistentContext }, use) => {
    await use(persistentContext)
  },

  page: async ({ context }, use) => {
    const page = await context.newPage()
    await use(page)
    await page.close()
  },
})
