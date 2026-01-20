import { expect, test } from '@playwright/test'

test('wallet connect button is available', async ({ page }) => {
  await page.goto('/baskets')

  const walletError = page.getByText('wallet error', { exact: true })
  await expect(walletError).toHaveCount(0)

  const connect = page.getByRole('button', { name: 'Connect' })
  await expect(connect).toBeVisible()
  await expect(connect).toBeEnabled()
})

