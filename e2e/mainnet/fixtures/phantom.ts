import { PHANTOM_EXTENSION_ID } from './walletExtensions'

import type { BrowserContext, Locator, Page } from '@playwright/test'

const PHANTOM_POPUP_URL = `chrome-extension://${PHANTOM_EXTENSION_ID}/popup.html`

async function tryClick(locator: Locator, timeoutMs = 800): Promise<boolean> {
  try {
    await locator.first().click({ timeout: timeoutMs })
    return true
  } catch {
    return false
  }
}

async function fillIfVisible(
  locator: Locator,
  value: string,
  timeoutMs = 800,
): Promise<boolean> {
  try {
    await locator.first().fill(value, { timeout: timeoutMs })
    return true
  } catch {
    return false
  }
}

export async function openPhantom(context: BrowserContext): Promise<Page> {
  const page = await context.newPage()
  await page.goto(PHANTOM_POPUP_URL)
  return page
}

export async function ensurePhantomReady(context: BrowserContext) {
  const seed = process.env.E2E_PHANTOM_SEED_PHRASE?.trim()
  const password = process.env.E2E_WALLET_PASSWORD?.trim() ?? ''
  if (!password) {
    throw new Error('Missing E2E_WALLET_PASSWORD for Phantom unlock/import.')
  }

  const page = await openPhantom(context)
  await page.waitForLoadState('domcontentloaded')

  // Best-effort unlock.
  await fillIfVisible(page.getByPlaceholder(/password/i), password)
  await tryClick(page.getByRole('button', { name: /unlock/i }))

  // Best-effort first-time import.
  if (seed) {
    await tryClick(
      page.getByRole('button', {
        name: /use secret recovery phrase|import wallet|i already have a wallet/i,
      }),
      1500,
    )
    await tryClick(page.getByRole('button', { name: /import/i }), 1500)

    await fillIfVisible(
      page.getByRole('textbox', {
        name: /secret recovery phrase|recovery phrase/i,
      }),
      seed,
      1500,
    )
    await fillIfVisible(page.getByPlaceholder(/password/i), password, 1500)
    await fillIfVisible(page.getByPlaceholder(/confirm/i), password, 1500)
    await tryClick(page.getByRole('button', { name: /continue|import/i }), 5000)
  }

  await page.close()
}

export async function waitForPhantomPopup(
  context: BrowserContext,
  timeoutMs = 30_000,
): Promise<Page> {
  const popup = await context.waitForEvent('page', {
    timeout: timeoutMs,
    predicate: (p) => p.url().includes(PHANTOM_EXTENSION_ID),
  })
  await popup.waitForLoadState('domcontentloaded')
  return popup
}

export async function phantomApproveConnection(context: BrowserContext) {
  const popup = await waitForPhantomPopup(context)
  await tryClick(popup.getByRole('button', { name: /connect/i }), 30_000)
  await popup.close()
}

export async function phantomApproveTransaction(context: BrowserContext) {
  const popup = await waitForPhantomPopup(context)
  await tryClick(
    popup.getByRole('button', { name: /approve|confirm|send/i }),
    30_000,
  )
  await popup.close()
}
