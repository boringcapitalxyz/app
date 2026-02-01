import { METEOR_EXTENSION_ID } from './walletExtensions'

import type { BrowserContext, Locator, Page } from '@playwright/test'

async function tryClick(locator: Locator, timeoutMs = 800): Promise<boolean> {
  try {
    await locator.first().click({ timeout: timeoutMs })
    return true
  } catch {
    return false
  }
}

export async function waitForMeteorPopup(
  context: BrowserContext,
  timeoutMs = 30_000,
): Promise<Page> {
  const popup = await context.waitForEvent('page', {
    timeout: timeoutMs,
    predicate: (p) => p.url().includes(METEOR_EXTENSION_ID),
  })
  await popup.waitForLoadState('domcontentloaded')
  return popup
}

export async function meteorApprove(context: BrowserContext) {
  const popup = await waitForMeteorPopup(context)
  await tryClick(
    popup.getByRole('button', { name: /approve|confirm|allow/i }),
    30_000,
  )
  await popup.close()
}
