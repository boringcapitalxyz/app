import { expect, test } from '@playwright/test'

test('deposit status refresh button is stable and renders icons', async ({
  page,
}) => {
  await page.route('**/api/trpc/deposit.status**', async (route) => {
    await new Promise((r) => setTimeout(r, 800))
    await route.continue()
  })

  await page.addInitScript(() => {
    let accounts: Array<string> = []
    const listeners = new Map<string, Set<(...args: Array<any>) => void>>()

    const emit = (event: string, ...args: Array<any>) => {
      const set = listeners.get(event)
      if (!set) return
      for (const fn of set) fn(...args)
    }

    const provider = {
      isMetaMask: true,
      request: ({
        method,
        params,
      }: {
        method: string
        params?: unknown
      }): Promise<unknown> => {
        if (method === 'eth_chainId') return Promise.resolve('0x1')
        if (method === 'eth_accounts') return Promise.resolve(accounts)
        if (method === 'eth_requestAccounts') {
          accounts = ['0x1111111111111111111111111111111111111111']
          emit('accountsChanged', accounts)
          return Promise.resolve(accounts)
        }
        if (method === 'personal_sign' || method === 'eth_sign') {
          return Promise.resolve(`0x${'11'.repeat(64)}1b`)
        }
        if (method === 'wallet_switchEthereumChain')
          return Promise.resolve(null)
        if (method === 'wallet_requestPermissions')
          return Promise.resolve(params ?? [])
        return Promise.resolve(null)
      },
      on: (event: string, handler: (...args: Array<any>) => void) => {
        const set = listeners.get(event) ?? new Set()
        set.add(handler)
        listeners.set(event, set)
      },
      removeListener: (
        event: string,
        handler: (...args: Array<any>) => void,
      ) => {
        listeners.get(event)?.delete(handler)
      },
    }

    const announceProvider = (detail: unknown) => {
      window.dispatchEvent(
        new CustomEvent('eip6963:announceProvider', { detail }),
      )
    }

    window.addEventListener('eip6963:requestProvider', () => {
      announceProvider({
        info: {
          icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>',
          name: 'MetaMask',
          rdns: 'io.metamask',
          uuid: '00000000-0000-0000-0000-000000000001',
        },
        provider,
      })
    })
  })

  await page.goto('/buckets/left-curve')

  await page.getByTestId('sign-in-button').click()
  await page.getByRole('button', { name: 'MetaMask' }).click()
  await expect(page.getByTestId('account-indicator')).toBeVisible()

  await page.getByRole('button', { name: 'Deposit' }).click()
  await expect(
    page.getByRole('heading', { name: 'DEPOSIT', exact: true }),
  ).toBeVisible()

  await expect(page.getByRole('heading', { name: 'STATUS' })).toBeVisible()

  const checkingButton = page.getByRole('button', { name: 'Checking status' })
  await expect(checkingButton).toBeVisible()
  await expect(checkingButton).toBeDisabled()

  const checkingBox = await checkingButton.boundingBox()
  expect(checkingBox).not.toBeNull()

  const checkingIcon = checkingButton.locator(
    'span[class*="icon-[lucide--loader]"]',
  )
  await expect(checkingIcon).toBeVisible()
  await expect(checkingIcon).toHaveClass(/animate-spin/)
  await expect
    .poll(async () => {
      return await checkingIcon.evaluate((el) => {
        return getComputedStyle(el).getPropertyValue('--svg').trim()
      })
    })
    .toContain('data:image/svg+xml')

  const refreshButton = page.getByRole('button', { name: 'Refresh status' })
  await expect(refreshButton).toBeVisible()
  await expect(refreshButton).toBeEnabled()

  const refreshBox = await refreshButton.boundingBox()
  expect(refreshBox).not.toBeNull()
  expect(
    Math.abs((refreshBox?.width ?? 0) - (checkingBox?.width ?? 0)),
  ).toBeLessThanOrEqual(1)

  const refreshIcon = refreshButton.locator(
    'span[class*="icon-[lucide--refresh-cw]"]',
  )
  await expect(refreshIcon).toBeVisible()
  await expect
    .poll(async () => {
      return await refreshIcon.evaluate((el) => {
        return getComputedStyle(el).getPropertyValue('--svg').trim()
      })
    })
    .toContain('data:image/svg+xml')

  await expect(refreshButton.locator('span.tabular-nums')).toHaveText(/^\d+$/)
})
