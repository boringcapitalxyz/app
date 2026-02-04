import { PHANTOM_EXTENSION_ID } from './walletExtensions'
import { sessionPath } from './session'

import type { BrowserContext, Locator, Page } from '@playwright/test'

const PHANTOM_POPUP_URL = `chrome-extension://${PHANTOM_EXTENSION_ID}/popup.html`
const PHANTOM_ONBOARDING_URL = `chrome-extension://${PHANTOM_EXTENSION_ID}/onboarding.html`
const PHANTOM_NOTIFICATION_URL = new RegExp(
  `^chrome-extension://${PHANTOM_EXTENSION_ID}/notification\\.html`,
)

function sessionStamp() {
  return `${Date.now()}`
}

async function closePhantomNotificationPopups(context: BrowserContext) {
  await Promise.all(
    context.pages().map(async (page) => {
      try {
        if (!PHANTOM_NOTIFICATION_URL.test(page.url())) return
        await page.close()
      } catch {
        // ignore
      }
    }),
  )
}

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

async function enablePhantomNotificationPostMessagePatch(
  context: BrowserContext,
) {
  const sw = await waitForPhantomServiceWorker(context)
  await sw.evaluate(() => {
    const g = globalThis as any
    if (g.__e2ePhantomNotificationPostMessagePatch) return
    g.__e2ePhantomNotificationPostMessagePatch = true

    if (!g.__e2ePhantomNotificationRequests) {
      g.__e2ePhantomNotificationRequests = {
        lastByPortName: {},
        historyByPortName: {},
      }
    }

    const shouldDelay = (name: unknown, msg: unknown) =>
      typeof name === 'string' &&
      name.startsWith('notification/') &&
      typeof msg === 'string' &&
      msg.includes('"method":"user_approveSolSign')

    const patchProto = (port: any) => {
      try {
        const proto = Object.getPrototypeOf(port)
        if (!proto || proto.__e2ePatchedPostMessage) return

        const original = proto.postMessage
        if (typeof original !== 'function') return

        proto.postMessage = function (msg: any) {
          try {
            const name = this?.name
            if (shouldDelay(name, msg)) {
              g.__e2ePhantomNotificationRequests.lastByPortName[name] = msg
              if (!g.__e2ePhantomNotificationRequests.historyByPortName[name]) {
                g.__e2ePhantomNotificationRequests.historyByPortName[name] = []
              }
              g.__e2ePhantomNotificationRequests.historyByPortName[name].push({
                t: Date.now(),
                msg,
              })

              const portRef = this
              // Send immediately, then retry shortly after. Phantom can
              // sometimes drop the initial message in automated sessions, but
              // fully delaying can also race with ports closing quickly.
              try {
                original.call(portRef, msg)
              } catch {
                // ignore
              }
              setTimeout(() => {
                try {
                  original.call(portRef, msg)
                } catch {
                  // ignore
                }
              }, 50)
              setTimeout(() => {
                try {
                  original.call(portRef, msg)
                } catch {
                  // ignore
                }
              }, 250)
              return
            }
          } catch {
            // ignore
          }
          return original.call(this, msg)
        }

        proto.__e2ePatchedPostMessage = true
      } catch {
        // ignore
      }
    }

    try {
      chrome.runtime.onConnect.addListener((port) => {
        patchProto(port)
      })
    } catch {
      // ignore
    }

    // Best-effort: patch immediately via a dummy port to avoid waiting for
    // the next onConnect event.
    try {
      const dummy = chrome.runtime.connect({ name: '__e2e_dummy' })
      patchProto(dummy)
      dummy.disconnect()
    } catch {
      // ignore
    }
  })
}

async function enablePhantomConnectionDebug(context: BrowserContext) {
  const sw = await waitForPhantomServiceWorker(context)
  await sw.evaluate(() => {
    const g = globalThis as any
    if (g.__e2ePhantomConnectDebug) return
    g.__e2ePhantomConnectDebug = {
      connections: [] as Array<any>,
      outgoing: [] as Array<any>,
      incoming: [] as Array<any>,
      disconnects: [] as Array<any>,
    }

    try {
      chrome.runtime.onConnect.addListener((port) => {
        try {
          const name = port?.name ?? null
          try {
            const originalPost = port.postMessage.bind(port)
            port.postMessage = (msg: any) => {
              try {
                g.__e2ePhantomConnectDebug.outgoing.push({
                  t: Date.now(),
                  name,
                  type: typeof msg,
                  preview:
                    typeof msg === 'string'
                      ? msg.slice(0, 200)
                      : JSON.stringify(msg).slice(0, 200),
                })
              } catch {
                // ignore
              }
              return originalPost(msg)
            }

            port.onMessage.addListener((msg: any) => {
              try {
                g.__e2ePhantomConnectDebug.incoming.push({
                  t: Date.now(),
                  name,
                  type: typeof msg,
                  preview:
                    typeof msg === 'string'
                      ? msg.slice(0, 200)
                      : JSON.stringify(msg).slice(0, 200),
                })
              } catch {
                // ignore
              }
            })

            port.onDisconnect.addListener(() => {
              try {
                g.__e2ePhantomConnectDebug.disconnects.push({
                  t: Date.now(),
                  name,
                })
              } catch {
                // ignore
              }
            })
          } catch {
            // ignore
          }

          g.__e2ePhantomConnectDebug.connections.push({
            t: Date.now(),
            name,
            senderUrl: port?.sender?.url ?? null,
            senderTabUrl: port?.sender?.tab?.url ?? null,
            senderTabId: port?.sender?.tab?.id ?? null,
          })
        } catch {
          // ignore
        }
      })
    } catch {
      // ignore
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
    const parsePhantomMessage = (raw: unknown) => {
      if (!raw) return null
      if (typeof raw !== 'string') return raw

      const TAGS = new Set(['NAN', 'DATE', 'UINT8ARRAY', 'BIGINT', 'URL'])
      const reviver = (_key: string, value: any) => {
        if (!value || typeof value !== 'object') return value
        const keys = Object.keys(value)
        if (keys.length !== 1) return value
        const rawKey = keys[0]
        if (!rawKey || rawKey[0] !== '$') return value
        const tag = rawKey.slice(1)
        if (!TAGS.has(tag)) return value
        try {
          if (tag === 'NAN') return NaN
          if (tag === 'DATE') return new Date(value[rawKey])
          if (tag === 'UINT8ARRAY') return Uint8Array.from(value[rawKey])
          if (tag === 'BIGINT') return BigInt(value[rawKey])
          if (tag === 'URL') return new URL(value[rawKey])
        } catch {
          return value
        }
        return value
      }

      try {
        return JSON.parse(raw, reviver)
      } catch {
        try {
          return JSON.parse(raw)
        } catch {
          return raw
        }
      }
    }

    const stringifyPhantomMessage = (value: unknown) => {
      try {
        return JSON.stringify(value)
      } catch {
        return String(value)
      }
    }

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

    const waitFor = async <T>(
      fn: () => T | null | undefined,
      timeoutMs: number,
      label: string,
    ): Promise<T> => {
      const start = Date.now()
      while (Date.now() - start < timeoutMs) {
        const v = fn()
        if (v !== null && v !== undefined) return v
        await new Promise((r) => setTimeout(r, 100))
      }
      throw new Error(`Timed out waiting for Phantom (${label}).`)
    }

    const waitForDisconnect = (port: chrome.runtime.Port, timeoutMs: number) =>
      new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error('Timed out waiting for Phantom disconnect.'))
        }, timeoutMs)
        port.onDisconnect.addListener(() => {
          clearTimeout(timer)
          resolve()
        })
      })

    const windowId = await getCurrentWindowId()
    const portName = `notification/${windowId}`

    const g = globalThis as any
    const hookedPort = await waitFor(
      () => g?.__e2ePhantom?.ports?.[portName] ?? null,
      10_000,
      `port ${portName}`,
    ).catch(() => null)

    const port: chrome.runtime.Port =
      hookedPort ?? chrome.runtime.connect({ name: portName })

    const isApprovalRequest = (
      raw: unknown,
    ): { id: unknown; method: string } | null => {
      const parsed = parsePhantomMessage(raw)
      if (!parsed || typeof parsed !== 'object') return null
      const req = (parsed as any).req ?? (parsed as any).request ?? parsed
      const id = req?.id ?? (parsed as any).id
      const method = req?.method ?? (parsed as any).method
      const methodStr = typeof method === 'string' ? method : ''
      if (!methodStr.startsWith('user_approve')) return null
      return { id, method: methodStr }
    }

    const getStoredApprovalRequest = () => {
      const stream = g?.__e2ePhantom?.messagesByPort?.[portName]
      if (Array.isArray(stream) && stream.length) {
        for (let i = stream.length - 1; i >= 0; i--) {
          const msg = stream[i]?.msg
          if (msg === undefined) continue
          if (isApprovalRequest(msg)) return msg
        }
      }
      const latest = g?.__e2ePhantom?.lastMessageByPort?.[portName]
      if (latest !== undefined && isApprovalRequest(latest)) return latest
      return null
    }

    const waitForApprovalRequest = (timeoutMs: number) =>
      new Promise<unknown>((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(
            new Error(
              `Timed out waiting for Phantom approval request (${portName}).`,
            ),
          )
        }, timeoutMs)

        const handler = (msg: unknown) => {
          if (!isApprovalRequest(msg)) return
          clearTimeout(timer)
          try {
            port.onMessage.removeListener(handler)
          } catch {
            // ignore
          }
          resolve(msg)
        }

        port.onMessage.addListener(handler)
      })

    const requestRaw =
      getStoredApprovalRequest() ??
      (await Promise.race([
        waitFor(getStoredApprovalRequest, 30_000, `approval ${portName}`).catch(
          () => null,
        ),
        waitForApprovalRequest(30_000).catch(() => null),
      ]))

    const requestParsed = parsePhantomMessage(requestRaw)
    if (!requestParsed || typeof requestParsed !== 'object') {
      port.disconnect()
      throw new Error('Failed to read Phantom approval request.')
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

    port.postMessage(stringifyPhantomMessage(response))
    await waitForDisconnect(port, 30_000)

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
    const tosByTestId = page.getByTestId(
      'onboarding-form-terms-of-service-checkbox',
    )
    const tosFallback = page.locator('input[type="checkbox"]').first()
    const tosCheckbox =
      (await tosByTestId.count().catch(() => 0)) > 0 ? tosByTestId : tosFallback

    await tosCheckbox.waitFor({ state: 'visible', timeout: 30_000 })

    const isTosChecked = async () => {
      const aria = await tosCheckbox
        .getAttribute('aria-checked')
        .catch(() => '')
      if (aria === 'true') return true
      return await tosCheckbox.isChecked().catch(() => false)
    }

    for (let attempt = 0; attempt < 5; attempt++) {
      if (await isTosChecked()) break
      await tosCheckbox.click({ timeout: 10_000, force: true }).catch(() => {})
      await page.waitForTimeout(250)
    }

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
        .screenshot({
          path: sessionPath(
            'phantom',
            `onboarding-continue-${sessionStamp()}.png`,
          ),
        })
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
  await enablePhantomNotificationPostMessagePatch(context)

  if ((process.env.E2E_DEBUG_PHANTOM ?? '').trim() === '1') {
    await enablePhantomConnectionDebug(context)
  }
}

export async function waitForPhantomPopup(
  context: BrowserContext,
  timeoutMs = 30_000,
): Promise<Page> {
  const deadline = Date.now() + timeoutMs
  const phantomUrl = PHANTOM_NOTIFICATION_URL

  // Phantom sometimes reuses an existing notification window, so the popup may
  // already exist by the time we start waiting.
  const existingNotifications = context
    .pages()
    .filter((page) => phantomUrl.test(page.url()))
  const existing = existingNotifications.at(-1)
  if (existing) {
    await existing.waitForLoadState('domcontentloaded').catch(() => {})
    return existing
  }

  while (Date.now() < deadline) {
    const remaining = deadline - Date.now()
    let popup: Page
    try {
      popup = await context.waitForEvent('page', { timeout: remaining })
    } catch {
      break
    }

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
      await popup.close().catch(() => {})
    }
  }

  throw new Error('Timed out waiting for Phantom notification popup.')
}

export async function phantomApproveConnection(
  context: BrowserContext,
  timeoutMs = 30_000,
) {
  const debug = (process.env.E2E_DEBUG_PHANTOM ?? '').trim() === '1'

  await forcePhantomNotificationApprovals(context)
  await closePhantomNotificationPopups(context)
  const popup = await waitForPhantomPopup(context, timeoutMs)
  await popup
    .screenshot({
      path: sessionPath('phantom', `connect-popup-${sessionStamp()}.png`),
    })
    .catch(() => {})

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
      console.log('[e2e] phantom connect popup url:', popup.url())
      if (text) {
        console.log(
          '[e2e] phantom connect popup text:',
          text.trim().slice(0, 200),
        )
      }
      if (Array.isArray(buttons) && buttons.length) {
        console.log(
          '[e2e] phantom connect popup buttons:',
          buttons.slice(0, 8).join(' | '),
        )
      }
    } catch {
      // ignore
    }
  }

  try {
    const res = await phantomAutoApproveNotification(popup)
    console.log('[e2e] phantom auto-approve connection:', res.method)
  } catch {
    // Fallback to UI clicking if notification automation fails.
    const checkboxes = popup.locator('input[type="checkbox"]')
    if ((await checkboxes.count().catch(() => 0)) > 0) {
      await checkboxes
        .first()
        .check({ timeout: 5_000 })
        .catch(() => {})
    }

    await tryClick(
      popup.getByRole('button', { name: /connect|approve|confirm|continue/i }),
      30_000,
    )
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
  await closePhantomNotificationPopups(context)
  const popup = await waitForPhantomPopup(context, timeoutMs)

  if (debug) {
    popup.on('pageerror', (err) => {
      const msg = err instanceof Error ? err.message : String(err)
      console.log('[e2e] phantom popup pageerror:', msg)
    })
    popup.on('console', (msg) => {
      if (msg.type() === 'error') {
        console.log('[e2e] phantom popup console error:', msg.text())
      }
    })
    popup.on('response', (res) => {
      const status = res.status()
      if (status >= 400) {
        console.log('[e2e] phantom popup http', status, res.url())
      }
    })
  }

  await popup
    .screenshot({
      path: sessionPath('phantom', `tx-popup-${sessionStamp()}-open.png`),
    })
    .catch(() => {})

  // Start port-based auto-approval immediately so we don't miss the request
  // while the UI is still mounting (common in `--headless=new` runs).
  let autoApproveResult: { id: unknown; method: string } | null = null
  const autoApprove = phantomAutoApproveNotification(popup)
    .then((res) => {
      console.log('[e2e] phantom auto-approve transaction:', res.method)
      autoApproveResult = res
      return res
    })
    .catch((err) => {
      if (debug) {
        const msg = err instanceof Error ? err.message : String(err)
        console.log('[e2e] phantom auto-approve transaction failed:', msg)
      }
      return null
    })

  // Phantom's notification UI can take a moment to mount.
  await popup
    .waitForFunction(() => {
      const root = document.querySelector('#root')
      return Boolean(root && root.childElementCount > 0)
    }, {})
    .catch(() => {})

  if (debug) {
    try {
      const diag = await popup
        .evaluate(async () => {
          const root = document.querySelector('#root')
          const scripts = Array.from(document.querySelectorAll('script')).map(
            (s) => s.src || 'inline',
          )
          const hook = (globalThis as any).__e2ePhantom

          const tabUrl = await new Promise<string | null>((resolve) => {
            try {
              chrome.tabs.getCurrent((tab) => {
                resolve(typeof tab?.url === 'string' ? tab.url : null)
              })
            } catch {
              resolve(null)
            }
          })

          let runtimeBaseUrl: string | null = null
          let runtimeNotificationUrl: string | null = null
          try {
            runtimeBaseUrl = chrome.runtime.getURL('')
            runtimeNotificationUrl = chrome.runtime.getURL('notification.html')
          } catch {
            runtimeBaseUrl = null
            runtimeNotificationUrl = null
          }
          const html = document.documentElement.outerHTML
          return {
            href: location.href,
            readyState: document.readyState,
            bodyChildren: document.body.childElementCount,
            rootChildren: root ? root.childElementCount : 0,
            scriptCount: scripts.length,
            htmlLen: html.length,
            htmlHead: html.slice(0, 200),
            tabUrl,
            runtimeBaseUrl,
            runtimeNotificationUrl,
            hasHook: Boolean(hook),
            hookPorts: hook ? Object.keys(hook.ports ?? {}).slice(0, 5) : [],
          }
        })
        .catch(() => null)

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
      const roleButtons = await popup
        .evaluate(() =>
          Array.from(document.querySelectorAll('[role="button"]'))
            .map((b) => (b as HTMLElement).innerText.trim())
            .filter(Boolean),
        )
        .catch(() => [])
      console.log('[e2e] phantom tx popup url:', popup.url())
      if (diag)
        console.log('[e2e] phantom tx popup diag:', JSON.stringify(diag))
      if (text) {
        console.log('[e2e] phantom tx popup text:', text.trim().slice(0, 200))
      }
      console.log(
        '[e2e] phantom tx popup buttons:',
        Array.isArray(buttons) ? buttons.slice(0, 8).join(' | ') : '',
      )
      console.log(
        '[e2e] phantom tx popup role=button:',
        Array.isArray(roleButtons) ? roleButtons.slice(0, 8).join(' | ') : '',
      )

      try {
        const sw = await waitForPhantomServiceWorker(context)
        const connections = await sw
          .evaluate(() => {
            const g = globalThis as any
            const items = g.__e2ePhantomConnectDebug?.connections ?? []
            return Array.isArray(items) ? items.slice(-8) : []
          })
          .catch(() => [])
        if (connections.length) {
          console.log(
            '[e2e] phantom sw onConnect:',
            JSON.stringify(connections),
          )
        }

        const outgoing = await sw
          .evaluate(() => {
            const g = globalThis as any
            const items = g.__e2ePhantomConnectDebug?.outgoing ?? []
            return Array.isArray(items) ? items.slice(-8) : []
          })
          .catch(() => [])
        if (outgoing.length) {
          console.log('[e2e] phantom sw postMessage:', JSON.stringify(outgoing))
        }

        const incoming = await sw
          .evaluate(() => {
            const g = globalThis as any
            const items = g.__e2ePhantomConnectDebug?.incoming ?? []
            return Array.isArray(items) ? items.slice(-8) : []
          })
          .catch(() => [])
        if (incoming.length) {
          console.log('[e2e] phantom sw onMessage:', JSON.stringify(incoming))
        }

        const disconnects = await sw
          .evaluate(() => {
            const g = globalThis as any
            const items = g.__e2ePhantomConnectDebug?.disconnects ?? []
            return Array.isArray(items) ? items.slice(-8) : []
          })
          .catch(() => [])
        if (disconnects.length) {
          console.log(
            '[e2e] phantom sw onDisconnect:',
            JSON.stringify(disconnects),
          )
        }
      } catch {
        // ignore
      }
    } catch {
      // ignore
    }

    await popup
      .screenshot({
        path: sessionPath('phantom', `tx-popup-${sessionStamp()}-debug.png`),
      })
      .catch(() => {})
  }

  // Prefer UI interaction: Phantom's internal approval port can sometimes
  // resolve as "rejected" in headless extension sessions.
  try {
    const approveButton = popup.getByRole('button', {
      name: /approve|confirm|send|continue|next/i,
    })

    const maxSteps = 3
    for (let step = 0; step < maxSteps; step++) {
      if (popup.isClosed()) break
      if (autoApproveResult) break

      try {
        await approveButton
          .first()
          .waitFor({ state: 'visible', timeout: 2_000 })
        const deadline = Date.now() + 30_000
        while (Date.now() < deadline) {
          if (
            await approveButton
              .first()
              .isEnabled()
              .catch(() => false)
          )
            break
          await popup.waitForTimeout(250)
        }
        await approveButton.first().click({ timeout: 30_000 })
      } catch {
        break
      }

      // Give Phantom a moment to process / advance screens.
      await popup.waitForTimeout(500)
    }
  } catch {
    // ignore and fall back to port automation
  }

  // Wait for early auto-approval to either succeed or time out.
  if (!popup.isClosed()) {
    const res = await autoApprove
    if (!res) {
      // Phantom's notification approval request can race: the UI connects
      // before the background registers its onConnect handler, leaving the
      // window stuck waiting for a request message. Reloading typically forces
      // a fresh connect after the handler is ready.
      await popup.reload({ waitUntil: 'domcontentloaded' }).catch(() => {})
      await popup.waitForTimeout(500).catch(() => {})
      await phantomAutoApproveNotification(popup)
        .then((retry) => {
          console.log(
            '[e2e] phantom auto-approve transaction (retry):',
            retry.method,
          )
        })
        .catch((retryErr) => {
          if (debug) {
            const msg =
              retryErr instanceof Error ? retryErr.message : String(retryErr)
            console.log(
              '[e2e] phantom auto-approve transaction retry failed:',
              msg,
            )
          }
        })
    }
  }

  await popup.waitForEvent('close', { timeout: 60_000 }).catch(() => {})
  if (!popup.isClosed()) {
    await popup
      .screenshot({
        path: sessionPath('phantom', `tx-popup-${sessionStamp()}-close.png`),
      })
      .catch(() => {})
  }
  if (!popup.isClosed()) await popup.close().catch(() => {})
}
