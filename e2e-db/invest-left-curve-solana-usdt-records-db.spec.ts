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
  return (
    process.env.APP_DATABASE_URL ?? readDotenvValue('APP_DATABASE_URL') ?? ''
  )
}

test('dev-db: invest in Left-curve basket with solana usdt records an order row', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const StandardConnect = 'standard:connect'
    const StandardEvents = 'standard:events'
    const SolanaSignTransaction = 'solana:signTransaction'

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
          wallet.accounts = [
            {
              address: '11111111111111111111111111111111',
              publicKey: new Uint8Array(32),
              chains: ['solana:mainnet'],
              features: [SolanaSignTransaction],
            },
          ]
          return Promise.resolve()
        },
      }

      wallet.features[SolanaSignTransaction] = {
        version: '1.0.0',
        supportedTransactionVersions: ['legacy'],
        signTransaction: () => Promise.reject(new Error('not implemented')),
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

  await page.goto('/baskets/left-curve')

  const signIn = page.getByTestId('sign-in-button')
  await expect(signIn).toBeVisible({ timeout: 60_000 })
  await signIn.click()

  await expect(page.getByRole('dialog', { name: /sign in/i })).toBeVisible()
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

  const previewSection = page
    .locator('section.t-panel')
    .filter({ has: page.getByRole('heading', { name: 'PREVIEW' }) })

  await previewSection
    .locator('select.t-select')
    .selectOption('1cs_v1:sol:spl:Es9vMFrzaCERdT7abzZqkEw8YJf3oD7a9hJcTzZp9pW')

  await previewSection.getByPlaceholder('e.g. 100').fill('1')
  await previewSection.getByRole('button', { name: 'Preview' }).click()

  await expect(
    page.getByRole('heading', { name: /quote preview/i }),
  ).toBeVisible({ timeout: 60_000 })

  await previewSection
    .getByRole('button', { name: /confirm & execute/i })
    .click()

  const orderHeading = page.getByRole('heading', { name: /order/i })
  const confirmError = previewSection.locator('.t-panel.text-red-700').first()

  const confirmOutcome = await Promise.any([
    orderHeading
      .waitFor({ state: 'visible', timeout: 60_000 })
      .then(() => 'ok'),
    confirmError
      .waitFor({ state: 'visible', timeout: 60_000 })
      .then(() => 'err'),
  ]).catch(() => 'timeout')

  if (confirmOutcome !== 'ok') {
    const msg = (await confirmError.textContent())?.trim() ?? ''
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
      basket_id: string
      intents_account_id: string
    }>('select basket_id, intents_account_id from orders where id = $1', [
      orderId,
    ])

    expect(res.rowCount).toBe(1)
    expect(res.rows[0]?.basket_id).toBe('left-curve')
    expect(res.rows[0]?.intents_account_id).toBe('0'.repeat(64))
  } finally {
    await client
      .query('delete from orders where id = $1', [orderId])
      .catch(() => {})
    await client.end()
  }
})
