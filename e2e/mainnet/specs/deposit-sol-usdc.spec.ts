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

test('mainnet: solana stable deposit (Phantom)', async ({ page, context }) => {
  if ((process.env.E2E_RUN_SOL ?? '1').trim() !== '1') test.skip()

  await ensurePhantomReady(context)

  await page.goto('/')
  await page.getByRole('link', { name: 'View' }).first().click()

  await expect(page.getByTestId('sign-in-button')).toBeVisible({
    timeout: 30_000,
  })
  await page.getByTestId('sign-in-button').click()

  await page.getByRole('button', { name: /solana wallet/i }).click()
  await expect(
    page.getByRole('heading', { name: /connect a wallet on solana/i }),
  ).toBeVisible({
    timeout: 30_000,
  })
  await page.getByRole('button', { name: /phantom/i }).click()
  await phantomApproveConnection(context)

  await expect(page.getByTestId('account-indicator')).toBeVisible({
    timeout: 30_000,
  })

  const solSymbolRaw = (process.env.E2E_SOL_SYMBOL ?? 'USDC')
    .trim()
    .toUpperCase()
  const solSymbol = solSymbolRaw === 'USDT' ? 'USDT' : 'USDC'
  await selectFundingAsset(page, {
    symbol: solSymbol,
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
  await expect(page.getByRole('heading', { name: 'Order' })).toBeVisible({
    timeout: 60_000,
  })

  const depositButton = page.getByRole('button', { name: /send deposit/i })
  const planned = page
    .getByText('Planned transfers', { exact: true })
    .locator('..')
  const legCount = await planned.locator('li').count()

  await expect(depositButton).toBeEnabled({ timeout: 60_000 })
  await depositButton.click()

  for (let i = 0; i < legCount; i++) {
    await phantomApproveTransaction(context)
  }

  await expect(page.getByText(/insufficient|error/i)).toHaveCount(0)
})
