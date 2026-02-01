import { expect, test } from '../fixtures/test'

import { meteorApprove } from '../fixtures/meteor'
import {
  assertDepositAmountWithinMaxUsdc,
  getDepositAmount,
  getMaxUsdc,
} from '../fixtures/guardrails'
import { selectFundingAsset } from '../fixtures/selectFundingAsset'

test('mainnet: near usdc deposit (Meteor)', async ({ page, context }) => {
  if ((process.env.E2E_RUN_NEAR ?? '0').trim() !== '1') test.skip()

  await page.goto('/')
  await page.getByRole('link', { name: 'View' }).first().click()

  await expect(page.getByTestId('sign-in-button')).toBeVisible({
    timeout: 30_000,
  })
  await page.getByTestId('sign-in-button').click()

  await page.getByRole('button', { name: /near wallet/i }).click()
  // NearConnector opens an external/extension flow; approve in Meteor if prompted.
  await meteorApprove(context)

  await expect(page.getByTestId('account-indicator')).toBeVisible({
    timeout: 60_000,
  })

  await selectFundingAsset(page, {
    symbol: 'USDC',
    chainPreference: ['near'],
    kind: 'near',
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
    await meteorApprove(context)
  }

  await expect(page.getByText(/insufficient|error/i)).toHaveCount(0)
})
