import { expect, test } from '../fixtures/test'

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
})
