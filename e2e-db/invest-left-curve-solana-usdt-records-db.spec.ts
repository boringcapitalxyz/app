import fs from 'node:fs'

import { expect, test } from '@playwright/test'
import pg from 'pg'

function stripOptionalQuotes(value: string): string {
  const trimmed = value.trim()
  const isDoubleQuoted = trimmed.startsWith('"') && trimmed.endsWith('"')
  const isSingleQuoted = trimmed.startsWith("'") && trimmed.endsWith("'")
  if (isDoubleQuoted || isSingleQuoted) return trimmed.slice(1, -1)
  return trimmed
}

function readDotenvValue(key: string): string | undefined {
  const envPath = `${process.cwd()}/.env`
  if (!fs.existsSync(envPath)) return undefined

  const text = fs.readFileSync(envPath, 'utf-8')
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    const k = trimmed.slice(0, eq).trim()
    if (k !== key) continue
    const rawValue = trimmed.slice(eq + 1).trim()
    return stripOptionalQuotes(rawValue)
  }
  return undefined
}

function getAppDatabaseUrl(): string {
  const infoPath = process.env.E2E_DB_INFO_PATH
  if (infoPath && fs.existsSync(infoPath)) {
    const raw = fs.readFileSync(infoPath, 'utf-8')
    const parsed = JSON.parse(raw) as { databaseUrl?: unknown }
    const url = typeof parsed.databaseUrl === 'string' ? parsed.databaseUrl : ''
    if (url) return url
  }

  const direct =
    process.env.APP_DATABASE_URL ?? readDotenvValue('APP_DATABASE_URL') ?? ''
  if (direct) return direct

  throw new Error(
    'Missing app database URL. Expected E2E_DB_INFO_PATH to be set by Playwright config (ephemeral DB), or APP_DATABASE_URL in env/.env.',
  )
}

test('dev-db: invest in Left-curve bucket with solana usdt records an order row', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const StandardConnect = 'standard:connect'
    const StandardEvents = 'standard:events'
    const SolanaSignTransaction = 'solana:signTransaction'
    const SolanaSignMessage = 'solana:signMessage'

    const createWallet = () => {
      const wallet: any = {
        name: 'Mock Solana Wallet',
        icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>',
        accounts: [],
        features: {},
      }

      wallet.features[StandardEvents] = {
        version: '1.0.0',
        on: () => () => {},
      }

      wallet.features[StandardConnect] = {
        version: '1.0.0',
        connect: () => {
          // Keep a stable reference for wallet-standard method inputs.
          const account = {
            address: '11111111111111111111111111111111',
            publicKey: new Uint8Array(32),
            chains: ['solana:mainnet'],
            features: [SolanaSignTransaction, SolanaSignMessage],
          }

          wallet.accounts = [account]
          return Promise.resolve()
        },
      }

      wallet.features[SolanaSignTransaction] = {
        version: '1.0.0',
        supportedTransactionVersions: ['legacy'],
        signTransaction: () => Promise.reject(new Error('not implemented')),
      }

      wallet.features[SolanaSignMessage] = {
        version: '1.0.0',
        signMessage: (...inputs: Array<any>) => {
          const signature = new Uint8Array(64)
          signature.fill(7)
          return Promise.resolve(
            inputs.map((i) => ({
              signedMessage: i.message,
              signature,
              signatureType: 'ed25519',
            })),
          )
        },
      }

      wallet.version = '1.0.0'
      wallet.chains = ['solana:mainnet']
      wallet.accounts = []
      wallet.uuid = 'mock-solana-wallet'

      return wallet
    }

    ;(navigator as any).wallets = [
      ({ register }: any) => register(createWallet()),
    ]
  })

  await page.goto('/buckets/left-curve')

  const signIn = page.getByTestId('sign-in-button')
  await expect(signIn).toBeVisible({ timeout: 60_000 })
  await signIn.click()

  await expect(page.getByRole('dialog', { name: /sign in/i })).toBeVisible({
    timeout: 30_000,
  })
  await page.getByRole('button', { name: 'Solana Wallet' }).click()

  await expect(
    page.getByRole('heading', { name: /connect a wallet on solana/i }),
  ).toBeVisible({ timeout: 30_000 })

  await page
    .getByRole('button', { name: 'Mock Solana Wallet' })
    .click({ timeout: 30_000 })

  await expect(page.getByTestId('account-indicator')).toBeVisible({
    timeout: 30_000,
  })

  async function ensureVerifyBackendDialogClosed(): Promise<void> {
    const heading = page
      .locator('#headlessui-portal-root')
      .getByRole('heading', { name: /verification required/i })

    if ((await heading.count()) === 0) return
    const firstHeading = heading.first()
    if (!(await firstHeading.isVisible())) return

    // HeadlessUI Dialog renders via a portal + backdrop that intercepts pointer events.
    // If it's open, close it before interacting with the page.
    const closeButton = firstHeading.locator('..').locator('button', {
      hasText: '✕',
    })
    await closeButton.click({ timeout: 10_000 })
    await expect(firstHeading).toBeHidden({ timeout: 10_000 })
  }

  async function withVerifyDialogDismiss<T>(
    action: () => Promise<T>,
  ): Promise<T> {
    let lastError: unknown
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await ensureVerifyBackendDialogClosed()
      try {
        return await action()
      } catch (err) {
        lastError = err
        await ensureVerifyBackendDialogClosed()
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError))
  }

  // This dialog auto-opens for wallet verification; it isn't needed for order preview/confirm.
  const main = page.locator('main')

  await page
    .locator('#headlessui-portal-root')
    .getByRole('heading', { name: /verification required/i })
    .waitFor({ state: 'visible', timeout: 30_000 })
    .then(() => ensureVerifyBackendDialogClosed())
    .catch(() => {})

  await ensureVerifyBackendDialogClosed()

  const usdtTab = main.locator('[role="tab"]', { hasText: /^USDT$/ })
  await expect(usdtTab).toBeVisible({ timeout: 60_000 })
  await withVerifyDialogDismiss(() => usdtTab.click({ timeout: 10_000 }))

  const spendAmountInput = main.locator('input[aria-label="Spend amount"]')
  await expect(spendAmountInput).toBeVisible({ timeout: 60_000 })
  await withVerifyDialogDismiss(() =>
    spendAmountInput.fill('1', { timeout: 10_000 }),
  )

  const reviewButton = main.locator('button', { hasText: /^Review quote$/ })
  await expect(reviewButton).toBeEnabled({ timeout: 60_000 })
  await withVerifyDialogDismiss(() => reviewButton.click({ timeout: 10_000 }))

  const confirmDialog = page.getByRole('dialog', { name: 'Confirm order' })
  await expect(confirmDialog).toBeVisible({ timeout: 60_000 })
  await confirmDialog.getByRole('button', { name: /^Confirm$/ }).click()

  const executeError = confirmDialog.locator('.t-panel.text-red-700').first()
  const confirmOutcome = await Promise.any([
    page.waitForURL(/\/orders\//, { timeout: 60_000 }).then(() => 'ok'),
    executeError
      .waitFor({ state: 'visible', timeout: 60_000 })
      .then(() => 'err'),
  ]).catch(() => 'timeout')

  if (confirmOutcome !== 'ok') {
    const msg = (await executeError.textContent())?.trim() ?? ''
    await page
      .screenshot({ path: 'test-results/dev-db-invest-confirm-error.png' })
      .catch(() => {})
    throw new Error(
      confirmOutcome === 'timeout'
        ? 'Timed out waiting for order page navigation after confirm.'
        : `Confirm failed: ${msg || '(no message)'}`,
    )
  }

  const orderId = page.url().split('/orders/')[1]?.split(/[?#]/)[0] ?? ''
  expect(orderId).toMatch(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  )

  const appDbUrl = getAppDatabaseUrl()
  expect(appDbUrl).toMatch(/^postgres(ql)?:\/\//)

  const { Client } = pg
  const client = new Client({ connectionString: appDbUrl })
  await client.connect()

  try {
    const res = await client.query<{
      bucket_id: string
      intents_account_id: string
    }>(
      'select bucket_id, intents_account_id from bucket_orders where id = $1',
      [orderId],
    )

    expect(res.rowCount).toBe(1)
    expect(res.rows[0]?.bucket_id).toBe('left-curve')
    expect(res.rows[0]?.intents_account_id).toBe('0'.repeat(64))
  } finally {
    await client
      .query('delete from bucket_orders where id = $1', [orderId])
      .catch(() => {})
    await client.end()
  }
})
