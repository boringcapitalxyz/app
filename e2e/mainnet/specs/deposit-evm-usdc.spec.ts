import { expect, test } from '../fixtures/test'

import {
  ensureMetaMaskReady,
  metaMaskApproveConnection,
  metaMaskConfirmTransaction,
} from '../fixtures/metamask'
import {
  assertDepositAmountWithinMaxUsdc,
  getDepositAmount,
  getMaxUsdc,
} from '../fixtures/guardrails'
import { selectFundingAsset } from '../fixtures/selectFundingAsset'

test('mainnet: evm usdc deposit (MetaMask)', async ({ page, context }) => {
  if ((process.env.E2E_RUN_EVM ?? '1').trim() !== '1') test.skip()

  await ensureMetaMaskReady(context)

  await page.goto('/')
  await page.getByRole('link', { name: 'View' }).first().click()

  await expect(page.getByTestId('sign-in-button')).toBeVisible({
    timeout: 30_000,
  })
  await page.getByTestId('sign-in-button').click()

  await page.getByRole('button', { name: /metamask/i }).click()
  await metaMaskApproveConnection(context)

  await expect(page.getByTestId('account-indicator')).toBeVisible({
    timeout: 30_000,
  })

  const chainPref = (
    process.env.E2E_EVM_CHAIN_PREFERENCE ?? 'base,arb,op,pol,gnosis,eth'
  )
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

  await selectFundingAsset(page, {
    symbol: 'USDC',
    chainPreference: chainPref,
    kind: 'evm',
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

  // Send deposit (one tx per leg).
  const planned = page
    .getByText('Planned transfers', { exact: true })
    .locator('..')
  const legCount = await planned.locator('li').count()

  const depositButton = page.getByRole('button', { name: /send deposit/i })
  await expect(depositButton).toBeEnabled({ timeout: 60_000 })
  await depositButton.click()

  // Confirm N transfers, with an extra prompt allowance for a one-time network switch.
  let confirmed = 0
  let prompts = 0
  const maxPrompts = legCount + 3
  while (confirmed < legCount && prompts < maxPrompts) {
    const res = await metaMaskConfirmTransaction(context)
    prompts++
    if (res === 'confirmed') confirmed++
  }

  // UI should not show a wallet error after sending.
  await expect(page.getByText(/insufficient|error/i)).toHaveCount(0)
})
