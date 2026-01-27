import { expect, test } from '@playwright/test'

test('wallet connect button is available', async ({ page }) => {
  await page.goto('/baskets')

  const walletError = page.getByText('wallet error', { exact: true })
  await expect(walletError).toHaveCount(0)

  const signIn = page.getByTestId('sign-in-button')
  await expect(signIn).toBeVisible({ timeout: 15_000 })
  await expect(signIn).toBeEnabled()

  await signIn.click()
  await expect(page.getByRole('dialog', { name: /sign in/i })).toBeVisible()
  await expect(page.getByRole('button', { name: 'NEAR Wallet' })).toBeVisible()
})
