import { expect, test } from '@playwright/test'

test('app is usable: browse, preview, confirm, deposit', async ({ page }) => {
  await page.goto('/')

  await expect(page.getByRole('heading', { name: 'Baskets' })).toBeVisible()
  await expect(page.getByText('Pick a preconfigured basket.')).toBeVisible()

  await page.getByRole('link', { name: 'View' }).first().click()

  await expect(page.getByRole('heading', { name: 'Preview' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Preview' })).toBeEnabled()

  await page.getByPlaceholder('e.g. 100').fill('100')
  await page.getByRole('button', { name: 'Preview' }).click()
  await expect(
    page.getByRole('heading', { name: 'Quote Preview' }),
  ).toBeVisible()

  await page.getByRole('button', { name: 'Confirm & Execute' }).click()

  await expect(page.getByRole('heading', { name: 'Order' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Status' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Deposit' })).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Quote Preview' }),
  ).toBeVisible()

  await expect(
    page.getByText('PENDING_DEPOSIT', { exact: true }).first(),
  ).toBeVisible()

  await page.getByText('Troubleshooting', { exact: true }).click()
  await page.getByLabel('Deposit tx hash (optional submit)').fill('0xdeadbeef')
  await page.getByRole('button', { name: 'Submit deposit tx' }).click()

  await expect(
    page.getByText('PROCESSING', { exact: true }).first(),
  ).toBeVisible()
})

test('nav works: portfolio loads', async ({ page }) => {
  await page.goto('/baskets')
  await page.getByRole('link', { name: 'Portfolio' }).click()
  await expect(page.getByRole('heading', { name: 'Portfolio' })).toBeVisible()
})
