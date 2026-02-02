import { expect, test } from '@playwright/test'

test('app is usable: browse, review, confirm, navigate to order', async ({
  page,
}) => {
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

  await page.goto('/')

  await page.getByRole('link', { name: /view/i }).first().click()

  await expect(page.getByRole('heading', { name: 'ORDER' })).toBeVisible()
  await expect(page.getByTestId('sign-in-button')).toBeVisible({
    timeout: 15_000,
  })

  await page.getByTestId('sign-in-button').click()
  await page.getByRole('button', { name: 'MetaMask' }).click()
  await expect(page.getByTestId('account-indicator')).toBeVisible()

  await page.getByRole('combobox', { name: /^Funding asset$/ }).selectOption({
    label: 'USDC (Ethereum)',
  })

  await page.getByLabel('Spend amount').fill('100')
  await expect(page.getByRole('button', { name: 'Review' })).toBeEnabled()
  await page.getByRole('button', { name: 'Review' }).click()

  await expect(
    page.getByRole('dialog', { name: 'Confirm order' }),
  ).toBeVisible()

  await expect(
    page.getByRole('heading', { name: 'QUOTE PREVIEW' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Confirm' }).click()

  await expect(page.getByRole('heading', { name: 'ORDER' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'STATUS' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'LEGS' })).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'QUOTE PREVIEW' }),
  ).toBeVisible()
  await expect(page.getByRole('heading', { name: 'DEPOSIT' })).toHaveCount(0)

  await expect(
    page.getByText('PENDING_DEPOSIT', { exact: true }).first(),
  ).toBeVisible()
})

test('nav works: portfolio loads', async ({ page }) => {
  await page.goto('/baskets')
  await page.getByRole('link', { name: 'Portfolio' }).click()
  await expect(page.getByRole('heading', { name: 'Portfolio' })).toBeVisible()
})

test('deposit widget loads and returns a demo quote', async ({ page }) => {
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

  await page.goto('/baskets/left-curve')

  await expect(page.getByRole('heading', { name: 'ORDER' })).toBeVisible()
  await expect(page.getByTestId('sign-in-button')).toBeVisible({
    timeout: 15_000,
  })

  await page.getByTestId('sign-in-button').click()
  await page.getByRole('button', { name: 'MetaMask' }).click()
  await expect(page.getByTestId('account-indicator')).toBeVisible()

  const depositButton = page.getByRole('button', { name: 'Deposit' })
  await expect(depositButton).toBeEnabled({ timeout: 15_000 })
  await depositButton.scrollIntoViewIfNeeded()
  await depositButton.click()
  await expect(page.getByRole('dialog', { name: 'Deposit' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'DEPOSIT' })).toBeVisible()

  await page.getByTestId('deposit-token-symbol').selectOption({
    value: 'USDC',
  })
  await page.getByTestId('deposit-origin-chain').selectOption({
    value: 'eth',
  })
  await page.getByTestId('deposit-amount').fill('10')

  await expect(page.getByRole('button', { name: 'Get quote' })).toBeEnabled()
  await page.getByRole('button', { name: 'Get quote' }).click()

  await expect(page.getByRole('heading', { name: 'QUOTE' })).toBeVisible()
  await expect(page.getByTestId('deposit-address')).toHaveText(/.+/)
})
