import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const SOLANA_VIEW_AS_PATH =
  '/portfolio?viewAs=solana:5cM5GGHdChkRBRTYUKKkFwVHLFD9LtRmedksYFVth4yM'

async function expectNoMaximumDepthLoop(page: Page, path: string) {
  const errors: Array<string> = []

  page.on('console', (message) => {
    if (message.type() !== 'error') return
    errors.push(message.text())
  })
  page.on('pageerror', (error) => {
    errors.push(error.message)
  })

  await page.goto(path)
  await page.waitForTimeout(2_000)

  const loopErrors = errors.filter((message) =>
    /Maximum update depth exceeded/i.test(message),
  )
  expect(
    loopErrors,
    `Unexpected update-depth loop while loading ${path}`,
  ).toEqual([])
}

test('portfolio route has no update-depth loop', async ({ page }) => {
  await expectNoMaximumDepthLoop(page, '/portfolio')
})

test('portfolio viewAs route has no update-depth loop', async ({ page }) => {
  await expectNoMaximumDepthLoop(page, SOLANA_VIEW_AS_PATH)
})
