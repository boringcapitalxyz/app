import { createHmac } from 'node:crypto'

import { mnemonicToSeedSync } from '@scure/bip39'
import { base58 } from '@scure/base'
import { Keypair } from '@solana/web3.js'

import {
  getBqQuotesByRecipient,
  isBigQueryConfigured,
} from '../fixtures/bigquery'
import {
  ensurePhantomReady,
  phantomApproveConnection,
  phantomApproveTransaction,
} from '../fixtures/phantom'
import {
  assertDepositAmountWithinMaxUsdc,
  getDepositAmount,
  getMaxUsdc,
} from '../fixtures/guardrails'
import { selectFundingAsset } from '../fixtures/selectFundingAsset'
import { expect, test } from '../fixtures/test'

function u32be(n: number): Buffer {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(n >>> 0, 0)
  return b
}

function slip10Ed25519Master(seed: Uint8Array): {
  key: Buffer
  chainCode: Buffer
} {
  const I = createHmac('sha512', Buffer.from('ed25519 seed', 'utf8'))
    .update(Buffer.from(seed))
    .digest()
  return { key: I.subarray(0, 32), chainCode: I.subarray(32, 64) }
}

function slip10Ed25519DeriveHardened(
  node: { key: Buffer; chainCode: Buffer },
  index: number,
): { key: Buffer; chainCode: Buffer } {
  const hardened = (index | 0x80000000) >>> 0
  const data = Buffer.concat([Buffer.from([0]), node.key, u32be(hardened)])
  const I = createHmac('sha512', node.chainCode).update(data).digest()
  return { key: I.subarray(0, 32), chainCode: I.subarray(32, 64) }
}

function deriveEd25519SeedFromMnemonic(params: {
  mnemonic: string
  path: Array<number>
}): Uint8Array {
  const seed = mnemonicToSeedSync(params.mnemonic)
  let node = slip10Ed25519Master(seed)
  for (const idx of params.path) {
    node = slip10Ed25519DeriveHardened(node, idx)
  }
  return new Uint8Array(node.key)
}

function deriveSolanaIntentsAccountIdFromMnemonic(mnemonic: string): string {
  const seed = deriveEd25519SeedFromMnemonic({
    mnemonic,
    path: [44, 501, 0, 0],
  })
  const address = Keypair.fromSeed(seed).publicKey.toBase58()
  const bytes = base58.decode(address)
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

test('mainnet: invest in basket with solana usdt (Phantom)', async ({
  page,
  context,
}) => {
  if ((process.env.E2E_RUN_SOL ?? '1').trim() !== '1') test.skip()

  test.setTimeout(900_000)

  await ensurePhantomReady(context)

  await page.goto('/')
  await page.getByRole('link', { name: 'View' }).first().click()

  const signInButton = page.getByTestId('sign-in-button')
  const accountIndicator = page.getByTestId('account-indicator')

  await Promise.race([
    signInButton.waitFor({ state: 'visible', timeout: 60_000 }),
    accountIndicator.waitFor({ state: 'visible', timeout: 60_000 }),
  ])

  // Keep the test deterministic: start disconnected.
  if (await accountIndicator.isVisible().catch(() => false)) {
    await accountIndicator.click()
    const disconnectButton = page.getByRole('button', { name: 'DISCONNECT' })
    if (await disconnectButton.isVisible().catch(() => false)) {
      await disconnectButton.click()
    }
    await expect(signInButton).toBeVisible({ timeout: 60_000 })
  }

  await signInButton.click()

  await page.getByRole('button', { name: /solana wallet/i }).click()
  await expect(
    page.getByRole('heading', { name: /connect a wallet on solana/i }),
  ).toBeVisible({
    timeout: 30_000,
  })
  const phantomButton = page.getByRole('button', { name: /phantom/i })
  const connectApproval = phantomApproveConnection(context, 15_000).catch(
    () => null,
  )
  await phantomButton.click()
  await connectApproval

  await expect(page.getByTestId('account-indicator')).toBeVisible({
    timeout: 30_000,
  })

  await selectFundingAsset(page, {
    symbol: 'USDT',
    chainPreference: ['sol'],
    kind: 'solana',
  })

  await page.getByPlaceholder('e.g. 100').fill(getDepositAmount())
  assertDepositAmountWithinMaxUsdc(getMaxUsdc())

  await page.getByRole('button', { name: 'Preview' }).click()
  await expect(
    page.getByRole('heading', { name: /quote preview/i }),
  ).toBeVisible({ timeout: 60_000 })

  const orderStartedAt = new Date()
  await page.getByRole('button', { name: /confirm & execute/i }).click()

  const orderHeading = page.getByRole('heading', { name: /order/i })
  const previewSection = page
    .getByRole('heading', { name: 'PREVIEW' })
    .locator('..')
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
      .screenshot({ path: 'test-results/invest-confirm-error.png' })
      .catch(() => {})
    throw new Error(
      confirmOutcome === 'timeout'
        ? 'Timed out waiting for order page navigation after confirm.'
        : `Confirm failed: ${msg || '(no message)'}`,
    )
  }

  const orderId = page.url().split('/orders/')[1]?.split(/[?#]/)[0] ?? ''
  if (orderId) console.log('[e2e] order id:', orderId)

  const planned = page
    .getByText('Planned transfers', { exact: true })
    .locator('..')
  const legCount = await planned.locator('li').count()
  console.log('[e2e] planned transfers:', legCount)

  const depositAddresses = (
    await planned.locator('div.break-all.font-mono').allTextContents()
  )
    .map((t) => t.trim())
    .filter(Boolean)
  if (depositAddresses.length > 0) {
    console.log('[e2e] deposit addresses:', depositAddresses.length)
  }

  const depositButton = page.getByRole('button', { name: /send deposit/i })
  await expect(depositButton).toBeEnabled({ timeout: 60_000 })

  const firstApproval = phantomApproveTransaction(context, 15_000).catch(
    () => null,
  )
  await depositButton.click()
  await firstApproval

  for (let i = 1; i < legCount; i++) {
    await phantomApproveTransaction(context)
  }

  await expect(page.getByText(/insufficient|error/i)).toHaveCount(0)

  const statusBadge = page
    .locator('section.t-panel')
    .filter({ has: page.getByRole('heading', { name: 'STATUS' }) })
    .locator('.t-badge')

  await expect
    .poll(
      async () => {
        const status = (await statusBadge.textContent())?.trim() ?? ''
        if (
          status === 'FAILED' ||
          status === 'REFUNDED' ||
          status === 'INCOMPLETE_DEPOSIT'
        ) {
          throw new Error(`Order failed with status: ${status}`)
        }
        return status
      },
      { timeout: 600_000, intervals: [2_000, 5_000, 10_000] },
    )
    .toBe('SUCCESS')

  // Verify the order is indexed in BigQuery (quotes table).
  if (depositAddresses.length > 0) {
    if (!isBigQueryConfigured()) {
      throw new Error(
        'BigQuery not configured (missing BQ_BILLING_PROJECT/BQ_DATA_PROJECT/BQ_DATASET and GOOGLE_APPLICATION_CREDENTIALS).',
      )
    }

    const mnemonic = process.env.E2E_PHANTOM_SEED_PHRASE?.trim() ?? ''
    if (!mnemonic) {
      throw new Error(
        'Missing E2E_PHANTOM_SEED_PHRASE for BigQuery verification.',
      )
    }
    const recipient = deriveSolanaIntentsAccountIdFromMnemonic(mnemonic)
    const expected = depositAddresses.slice().sort().join('|')

    await expect
      .poll(
        async () => {
          const rows = await getBqQuotesByRecipient({
            recipient,
            depositAddresses,
            minTimestamp: new Date(orderStartedAt.getTime() - 5 * 60_000),
            limit: 50,
          })
          const found = rows
            .map((r) => r.deposit_address ?? '')
            .filter(Boolean)
            .sort()
            .join('|')
          return { found, count: rows.length }
        },
        { timeout: 10 * 60_000, intervals: [5_000, 10_000, 20_000] },
      )
      .toEqual({ found: expected, count: depositAddresses.length })
  }
})
