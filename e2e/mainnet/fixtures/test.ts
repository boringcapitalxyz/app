import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { test as base, expect as baseExpect, chromium } from '@playwright/test'

import { loadDotenvFiles } from './dotenv'
import { sessionPath } from './session'
import {
  PHANTOM_EXTENSION_ID,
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
    async ({ browserName: _browserName }, use) => {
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

      await persistentContext.addInitScript(`
(() => {
  try {
    const phantomId = '${PHANTOM_EXTENSION_ID}';
    const href = location.href || '';
    if (!href.startsWith('chrome-extension://' + phantomId + '/')) return;
    if (typeof chrome === 'undefined' || !chrome.runtime) return;
    const rt = chrome.runtime;
    if (rt.__e2ePatchedConnect) return;
    if (typeof rt.connect !== 'function') return;
    const originalConnect = rt.connect.bind(rt);
    rt.connect = function (...args) {
      const port = originalConnect(...args);
      try {
        const g = globalThis;
        if (!g.__e2ePhantom) {
          g.__e2ePhantom = {
            ports: {},
            lastMessage: null,
            lastMessageByPort: {},
            messagesByPort: {},
          };
        }

        const name = port && typeof port.name === 'string' ? port.name : '';
        if (name) {
          g.__e2ePhantom.ports[name] = port;
        }
        g.__e2ePhantom.lastPort = port;

        port.onMessage.addListener((msg) => {
          g.__e2ePhantom.lastMessage = msg;
          if (name) {
            g.__e2ePhantom.lastMessageByPort[name] = msg;
            if (!g.__e2ePhantom.messagesByPort[name]) {
              g.__e2ePhantom.messagesByPort[name] = [];
            }
            g.__e2ePhantom.messagesByPort[name].push({
              t: Date.now(),
              msg,
            });
          }
        });
      } catch {
        // ignore
      }
      return port;
    };
    rt.__e2ePatchedConnect = true;
  } catch {
    // ignore
  }
})();
`)

      await use(persistentContext)
      await persistentContext.close()
    },
    { scope: 'worker' },
  ],

  context: async ({ persistentContext }, use) => {
    await use(persistentContext)
  },

  page: async ({ context }, use, testInfo) => {
    const page = await context.newPage()
    await use(page)
    if (testInfo.status !== testInfo.expectedStatus) {
      await page
        .screenshot({
          path: sessionPath(
            'failures',
            `${testInfo.title.replace(/[^a-z0-9-_.]+/gi, '_')}.png`,
          ),
          fullPage: true,
        })
        .catch(() => {})
    }
    await page.close()
  },
})
