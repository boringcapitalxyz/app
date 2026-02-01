import { METAMASK_EXTENSION_ID } from './walletExtensions'

import type { BrowserContext, Locator, Page } from '@playwright/test'

const METAMASK_HOME_URL = `chrome-extension://${METAMASK_EXTENSION_ID}/home.html`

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

export async function openMetaMask(context: BrowserContext): Promise<Page> {
  const page = await context.newPage()
  await page.goto(METAMASK_HOME_URL)
  return page
}

export async function ensureMetaMaskReady(context: BrowserContext) {
  const seed = process.env.E2E_MM_SEED_PHRASE?.trim()
  const password = process.env.E2E_WALLET_PASSWORD?.trim() ?? ''
  if (!password) {
    throw new Error('Missing E2E_WALLET_PASSWORD for MetaMask unlock/import.')
  }

  const page = await openMetaMask(context)
  await page.waitForLoadState('domcontentloaded')

  // Best-effort: if locked, unlock.
  await fillIfVisible(page.getByTestId('unlock-password'), password)
  await tryClick(page.getByRole('button', { name: /unlock/i }))

  // Best-effort first-time import.
  if (seed) {
    // Common onboarding buttons; order differs by version.
    await tryClick(page.getByRole('button', { name: /get started/i }), 1500)
    await tryClick(page.getByRole('button', { name: /import wallet/i }), 1500)
    await tryClick(
      page.getByRole('button', { name: /import an existing wallet/i }),
      1500,
    )
    await tryClick(page.getByRole('button', { name: /i agree/i }), 1500)
    await tryClick(page.getByRole('button', { name: /no thanks/i }), 1500)

    // Seed + password fields (MetaMask has changed these a lot; keep broad).
    const seedWords = seed.split(/\s+/).filter(Boolean)
    const seedAsLine = seedWords.join(' ')

    await fillIfVisible(
      page.getByRole('textbox', {
        name: /secret recovery phrase|seed phrase|recovery phrase/i,
      }),
      seedAsLine,
      1500,
    )
    await fillIfVisible(page.getByPlaceholder(/password/i), password, 1500)
    await fillIfVisible(
      page.getByPlaceholder(/confirm password/i),
      password,
      1500,
    )
    await tryClick(page.getByRole('checkbox').first(), 500)
    await tryClick(page.getByRole('button', { name: /import/i }), 1500)
    await tryClick(page.getByRole('button', { name: /all done|done/i }), 1500)
  }

  await page.close()
}

export async function waitForMetaMaskPopup(
  context: BrowserContext,
  timeoutMs = 30_000,
): Promise<Page> {
  const popup = await context.waitForEvent('page', {
    timeout: timeoutMs,
    predicate: (p) => p.url().includes(METAMASK_EXTENSION_ID),
  })
  await popup.waitForLoadState('domcontentloaded')
  return popup
}

export async function metaMaskApproveConnection(context: BrowserContext) {
  const popup = await waitForMetaMaskPopup(context)

  // Connection approval flow often includes "Next" then "Connect".
  await tryClick(popup.getByRole('button', { name: /next/i }), 10_000)
  await tryClick(popup.getByRole('button', { name: /connect/i }), 10_000)

  await popup.close()
}

export async function metaMaskConfirmTransaction(
  context: BrowserContext,
): Promise<'switched' | 'confirmed' | 'unknown'> {
  const popup = await waitForMetaMaskPopup(context)

  // Network switch prompt.
  if (
    await tryClick(popup.getByRole('button', { name: /switch network/i }), 1500)
  ) {
    await popup.close()
    return 'switched'
  }
  if (await tryClick(popup.getByRole('button', { name: /approve/i }), 1500)) {
    await popup.close()
    return 'confirmed'
  }

  // Main tx confirm.
  if (await tryClick(popup.getByRole('button', { name: /confirm/i }), 30_000)) {
    await popup.close()
    return 'confirmed'
  }
  if (await tryClick(popup.getByRole('button', { name: /sign/i }), 5_000)) {
    await popup.close()
    return 'confirmed'
  }

  await popup.close()
  return 'unknown'
}
