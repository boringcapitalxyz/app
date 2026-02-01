import { PHANTOM_EXTENSION_ID } from './walletExtensions'

import type { BrowserContext, Locator, Page } from '@playwright/test'

const PHANTOM_POPUP_URL = `chrome-extension://${PHANTOM_EXTENSION_ID}/popup.html`
const PHANTOM_ONBOARDING_URL = `chrome-extension://${PHANTOM_EXTENSION_ID}/onboarding.html`

async function waitForPhantomServiceWorker(
  context: BrowserContext,
  timeoutMs = 30_000,
) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const sw = context
      .serviceWorkers()
      .find((w) => w.url().includes(PHANTOM_EXTENSION_ID))
    if (sw) return sw
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error('Timed out waiting for Phantom service worker.')
}

async function ensurePhantomContentScripts(context: BrowserContext) {
  const sw = await waitForPhantomServiceWorker(context)
  const result: unknown = await sw.evaluate(async () => {
    const required = ['inpageScripts', 'contentScript']
    const scripts = await chrome.scripting.getRegisteredContentScripts()
    const byId = (id) => scripts.find((s) => s.id === id)

    const inpage = byId('inpageScripts')
    const content = byId('contentScript')

    const isInpageOk =
      inpage &&
      Array.isArray(inpage.js) &&
      inpage.js.length === 1 &&
      inpage.js[0] === 'solana.js' &&
      inpage.world === 'MAIN'
    const isContentOk =
      content &&
      Array.isArray(content.js) &&
      content.js.length === 2 &&
      content.js[0] === 'contentScript.js' &&
      content.js[1] === 'solanaActionsContentScript.js' &&
      content.world === 'ISOLATED'

    if (isInpageOk && isContentOk) {
      return { ok: true, already: true, ids: scripts.map((s) => s.id) }
    }

    try {
      await chrome.scripting.unregisterContentScripts({ ids: required })
    } catch {
      // ignore
    }

    // Phantom sometimes fails to register its own dynamic content scripts in
    // automated Chromium sessions. We register the minimal set needed for
    // Solana provider injection + signing.
    await chrome.scripting.registerContentScripts([
      {
        id: 'inpageScripts',
        matches: ['file://*/*', 'http://*/*', 'https://*/*'],
        js: ['solana.js'],
        runAt: 'document_start',
        allFrames: true,
        world: 'MAIN',
      },
      {
        id: 'contentScript',
        matches: ['file://*/*', 'http://*/*', 'https://*/*'],
        js: ['contentScript.js', 'solanaActionsContentScript.js'],
        runAt: 'document_start',
        allFrames: true,
        world: 'ISOLATED',
      },
    ])

    const after = (await chrome.scripting.getRegisteredContentScripts()).map(
      (s) => s.id,
    )
    return { ok: true, already: false, ids: after }
  })

  if (!result || typeof result !== 'object' || !(result as any).ok) {
    throw new Error('Failed to ensure Phantom content scripts.')
  }
}

async function forcePhantomNotificationApprovals(context: BrowserContext) {
  const sw = await waitForPhantomServiceWorker(context)
  await sw.evaluate(() => {
    try {
      const rt = (chrome as any)?.runtime
      if (!rt || !rt.getContexts || !rt.ContextType?.SIDE_PANEL) return
      if (rt.__e2ePatchedGetContexts) return

      const original = rt.getContexts.bind(rt)
      rt.getContexts = (options: any) => {
        try {
          const types = options?.contextTypes
          if (
            Array.isArray(types) &&
            types.includes(rt.ContextType.SIDE_PANEL)
          ) {
            return []
          }
        } catch {
          // ignore
        }
        return original(options)
      }
      rt.__e2ePatchedGetContexts = true
    } catch (err) {
      console.error('e2e: failed to patch Phantom runtime contexts', err)
    }
  })
}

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

async function phantomAutoApproveNotification(page: Page) {
  if (!page.url().includes('/notification.html')) {
    throw new Error(`Expected Phantom notification popup, got: ${page.url()}`)
  }

  return page.evaluate(async () => {
    const getCurrentWindowId = () =>
      new Promise<number>((resolve, reject) => {
        try {
          chrome.windows.getCurrent((w) => {
            if (!w || typeof w.id !== 'number') {
              reject(new Error('Failed to get current window id.'))
              return
            }
            resolve(w.id)
          })
        } catch (err) {
          reject(err)
        }
      })

    const waitForMessage = (port: chrome.runtime.Port, timeoutMs: number) =>
      new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error('Timed out waiting for Phantom approval request.'))
        }, timeoutMs)

        port.onMessage.addListener((msg) => {
          clearTimeout(timer)
          if (typeof msg === 'string') resolve(msg)
          else resolve(JSON.stringify(msg))
        })
      })

    const windowId = await getCurrentWindowId()
    const portName = `notification/${windowId}`
    const port = chrome.runtime.connect({ name: portName })

    const requestRaw = await waitForMessage(port, 30_000)
    let requestParsed: any
    try {
      requestParsed = JSON.parse(requestRaw)
    } catch (err) {
      port.disconnect()
      throw new Error(
        `Failed to parse Phantom approval request JSON: ${String(err)}`,
      )
    }

    const req = requestParsed?.req ?? requestParsed?.request ?? requestParsed
    const id = req?.id ?? requestParsed?.id
    const method = req?.method ?? requestParsed?.method
    const methodStr = typeof method === 'string' ? method : ''

    try {
      if (
        methodStr === 'user_approveSolSignAndSendTransaction' ||
        methodStr === 'user_approveSolSignTransaction'
      ) {
        const tx =
          req?.params?.[1]?.transaction ??
          requestParsed?.params?.[1]?.transaction ??
          null
        if (typeof tx === 'string' && tx) {
          console.log(
            '[e2e] phantom approval request tx:',
            `len=${tx.length}`,
            `head=${tx.slice(0, 16)}`,
          )
        }
      }
    } catch {
      // ignore
    }

    const shouldSign =
      methodStr.startsWith('user_approveSolSign') ||
      methodStr === 'user_approveSolSignIn'

    const response = {
      jsonrpc: '2.0',
      id,
      result: shouldSign ? { type: 'signAndSend' } : null,
    }

    port.postMessage(JSON.stringify(response))

    return { id, method: methodStr }
  })
}

export async function openPhantom(context: BrowserContext): Promise<Page> {
  const page = await context.newPage()
  await page.goto(PHANTOM_POPUP_URL)
  return page
}

async function openPhantomOnboarding(context: BrowserContext): Promise<Page> {
  const page = await context.newPage()
  await page.goto(PHANTOM_ONBOARDING_URL)
  return page
}

async function ensurePhantomImported(context: BrowserContext, seed: string) {
  const password = process.env.E2E_WALLET_PASSWORD?.trim() ?? ''
  if (!password) {
    throw new Error('Missing E2E_WALLET_PASSWORD for Phantom unlock/import.')
  }

  const words = seed.trim().split(/\s+/).filter(Boolean)
  if (words.length !== 12 && words.length !== 24) {
    throw new Error(`Invalid Phantom seed phrase word count: ${words.length}`)
  }

  const page = await openPhantomOnboarding(context)
  await page.waitForLoadState('domcontentloaded')

  const hasWalletButton = page.getByRole('button', {
    name: /i already have a wallet/i,
  })

  let shouldImport = false
  try {
    await hasWalletButton.waitFor({ state: 'visible', timeout: 10_000 })
    shouldImport = true
  } catch {
    shouldImport = false
  }

  if (shouldImport) {
    await hasWalletButton.click()

    await page
      .getByRole('button', { name: /import recovery phrase/i })
      .click({ timeout: 30_000 })

    if (words.length === 24) {
      const toggle = page.getByText(/24-word recovery phrase/i)
      if (await toggle.isVisible().catch(() => false)) {
        await toggle.click()
      }
    }

    await page
      .getByRole('button', { name: /import wallet/i })
      .waitFor({ state: 'visible', timeout: 30_000 })

    const phraseInputs = page.locator('input')
    await phraseInputs.first().waitFor({ state: 'visible', timeout: 30_000 })
    const phraseCount = await phraseInputs.count()
    if (phraseCount < words.length) {
      throw new Error(
        `Phantom recovery phrase screen has ${phraseCount} inputs; expected ${words.length}.`,
      )
    }
    for (let i = 0; i < words.length; i++) {
      await phraseInputs.nth(i).fill(words[i])
    }

    await page.getByRole('button', { name: /import wallet/i }).click()

    // Import Accounts
    await page.getByText(/import accounts/i).waitFor({ timeout: 60_000 })
    await page
      .getByRole('button', { name: /^continue$/i })
      .click({ timeout: 60_000 })

    // Create password
    await page.getByText(/create a password/i).waitFor({ timeout: 60_000 })
    const pwInputs = page.locator('input[type="password"]')
    await pwInputs.nth(0).fill(password)
    await pwInputs.nth(1).fill(password)

    // Phantom has changed the Terms of Service checkbox markup a few times.
    // Try multiple selectors and ensure it ends up checked.
    const tosCheckbox = page.locator('input[type="checkbox"]').first()
    await tosCheckbox.waitFor({ state: 'visible', timeout: 30_000 })
    await tosCheckbox.check({ timeout: 30_000 })

    const continueButton = page.getByRole('button', { name: /^continue$/i })

    const continueDeadline = Date.now() + 30_000
    while (Date.now() < continueDeadline) {
      if (await continueButton.isEnabled().catch(() => false)) break
      await page.waitForTimeout(250)
    }

    if (!(await continueButton.isEnabled().catch(() => false))) {
      const text = await page
        .locator('body')
        .innerText()
        .catch(() => '')
      await page
        .screenshot({ path: 'test-results/phantom-onboarding-continue.png' })
        .catch(() => {})
      throw new Error(
        `Phantom onboarding continue button never enabled. Current screen:\n${text
          .trim()
          .slice(0, 400)}`,
      )
    }

    await continueButton.click({ timeout: 30_000 })

    // Username can be an optional step. Wait for either:
    // - Create Username screen, or
    // - "You're all ready" / Get Started screen.
    const getStarted = page.getByRole('button', { name: /get started/i })
    const createUsername = page.getByText(/create username/i)

    let needsUsername = false
    const usernameDeadline = Date.now() + 60_000
    while (Date.now() < usernameDeadline) {
      if (await getStarted.isVisible().catch(() => false)) break
      if (await createUsername.isVisible().catch(() => false)) {
        needsUsername = true
        break
      }
      await page.waitForTimeout(500)
    }

    if (!needsUsername && !(await getStarted.isVisible().catch(() => false))) {
      const text = await page
        .locator('body')
        .innerText()
        .catch(() => '')
      throw new Error(
        `Timed out waiting for Phantom onboarding completion. Current screen:\n${text
          .trim()
          .slice(0, 400)}`,
      )
    }

    if (needsUsername) {
      await page
        .locator('input')
        .first()
        .fill(`e2e${Date.now().toString().slice(-6)}`)

      const usernameContinue = page.getByRole('button', { name: /^continue$/i })
      const deadline = Date.now() + 30_000
      while (Date.now() < deadline) {
        if (await usernameContinue.isEnabled().catch(() => false)) break
        await page.waitForTimeout(250)
      }
      await usernameContinue.click()
    }

    // All done
    if (await getStarted.isVisible({ timeout: 60_000 }).catch(() => false)) {
      await getStarted.click()
      await page.waitForTimeout(1000).catch(() => {})
    }
  }

  await page.close()
}

export async function ensurePhantomReady(context: BrowserContext) {
  const seed = process.env.E2E_PHANTOM_SEED_PHRASE?.trim()
  const password = process.env.E2E_WALLET_PASSWORD?.trim() ?? ''
  if (!password) {
    throw new Error('Missing E2E_WALLET_PASSWORD for Phantom unlock/import.')
  }

  if (seed) {
    await ensurePhantomImported(context, seed)
  }

  const page = await openPhantom(context)
  await page.waitForLoadState('domcontentloaded')

  // Best-effort unlock.
  await fillIfVisible(page.getByPlaceholder(/password/i), password)
  await tryClick(page.getByRole('button', { name: /unlock/i }))

  await page.close()

  await ensurePhantomContentScripts(context)
  await forcePhantomNotificationApprovals(context)
}

export async function waitForPhantomPopup(
  context: BrowserContext,
  timeoutMs = 30_000,
): Promise<Page> {
  const deadline = Date.now() + timeoutMs
  const phantomUrl = new RegExp(`^chrome-extension://${PHANTOM_EXTENSION_ID}/`)

  // Phantom sometimes reuses an existing notification window, so the popup may
  // already exist by the time we start waiting.
  for (const page of context.pages()) {
    try {
      if (!phantomUrl.test(page.url())) continue
      await page.waitForLoadState('domcontentloaded')
      return page
    } catch {
      // ignore and keep waiting
    }
  }

  while (Date.now() < deadline) {
    const remaining = deadline - Date.now()
    const popup = await context.waitForEvent('page', { timeout: remaining })

    try {
      if (!phantomUrl.test(popup.url())) {
        await popup.waitForURL(phantomUrl, {
          timeout: Math.min(5_000, deadline - Date.now()),
        })
      }

      await popup.waitForLoadState('domcontentloaded')
      return popup
    } catch {
      // Not a Phantom popup (or it closed); keep waiting.
    }
  }

  throw new Error('Timed out waiting for Phantom popup.')
}

export async function phantomApproveConnection(
  context: BrowserContext,
  timeoutMs = 30_000,
) {
  await forcePhantomNotificationApprovals(context)
  const popup = await waitForPhantomPopup(context, timeoutMs)
  try {
    const res = await phantomAutoApproveNotification(popup)
    console.log('[e2e] phantom auto-approve connection:', res.method)
  } catch {
    // Fallback to UI clicking if notification automation fails.
    await tryClick(popup.getByRole('button', { name: /connect/i }), 30_000)
  }
  await popup.waitForEvent('close', { timeout: 30_000 }).catch(() => {})
  if (!popup.isClosed()) await popup.close().catch(() => {})
}

export async function phantomApproveTransaction(
  context: BrowserContext,
  timeoutMs = 30_000,
) {
  const debug = (process.env.E2E_DEBUG_PHANTOM ?? '').trim() === '1'

  await forcePhantomNotificationApprovals(context)
  const popup = await waitForPhantomPopup(context, timeoutMs)

  if (debug) {
    try {
      const text = await popup
        .locator('body')
        .innerText()
        .catch(() => '')
      const buttons = await popup
        .evaluate(() =>
          Array.from(document.querySelectorAll('button'))
            .map((b) => b.innerText.trim())
            .filter(Boolean),
        )
        .catch(() => [])
      console.log('[e2e] phantom tx popup url:', popup.url())
      if (text) {
        console.log('[e2e] phantom tx popup text:', text.trim().slice(0, 200))
      }
      if (Array.isArray(buttons) && buttons.length) {
        console.log(
          '[e2e] phantom tx popup buttons:',
          buttons.slice(0, 8).join(' | '),
        )
      }
    } catch {
      // ignore
    }

    await popup
      .screenshot({ path: 'test-results/phantom-tx-popup-before.png' })
      .catch(() => {})
  }

  // Prefer UI interaction: Phantom's internal approval port can sometimes
  // resolve as "rejected" in headless extension sessions.
  const approveButton = popup.getByRole('button', {
    name: /approve|confirm|send/i,
  })
  try {
    await approveButton.waitFor({ state: 'visible', timeout: 30_000 })
    const deadline = Date.now() + 30_000
    while (Date.now() < deadline) {
      if (await approveButton.isEnabled().catch(() => false)) break
      await popup.waitForTimeout(250)
    }
    await approveButton.click({ timeout: 30_000 })
  } catch {
    try {
      const res = await phantomAutoApproveNotification(popup)
      console.log('[e2e] phantom auto-approve transaction:', res.method)
    } catch {
      await tryClick(approveButton, 30_000)
    }
  }

  await popup.waitForEvent('close', { timeout: 60_000 }).catch(() => {})
  if (debug && !popup.isClosed()) {
    await popup
      .screenshot({ path: 'test-results/phantom-tx-popup-after.png' })
      .catch(() => {})
  }
  if (!popup.isClosed()) await popup.close().catch(() => {})
}
