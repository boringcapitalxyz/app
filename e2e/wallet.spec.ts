import { expect, test } from '@playwright/test'

test('wallet connect button is available', async ({ page }) => {
  await page.goto('/buckets')

  const walletError = page.getByText('wallet error', { exact: true })
  await expect(walletError).toHaveCount(0)

  const signIn = page.getByTestId('sign-in-button')
  await expect(signIn).toBeVisible({ timeout: 15_000 })
  await expect(signIn).toBeEnabled()

  await signIn.click()
  await expect(page.getByRole('dialog', { name: /sign in/i })).toBeVisible()
  await expect(page.getByRole('button', { name: 'NEAR Wallet' })).toBeVisible()
})

test('does not log duplicate React key warnings for multiple MetaMask providers', async ({
  page,
}) => {
  const duplicateKeyWarnings: Array<string> = []
  page.on('console', (message) => {
    const text = message.text()
    if (text.includes('Encountered two children with the same key')) {
      duplicateKeyWarnings.push(text)
    }
  })

  await page.addInitScript(() => {
    const makeProvider = () => {
      return {
        request: ({
          method,
        }: {
          method: string
          params?: unknown
        }): Promise<unknown> => {
          if (method === 'eth_chainId') return Promise.resolve('0x1')
          if (method === 'eth_accounts') return Promise.resolve([])
          return Promise.resolve(null)
        },
        on: () => {},
      }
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
        provider: makeProvider(),
      })

      announceProvider({
        info: {
          icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>',
          name: 'MetaMask',
          rdns: 'io.metamask.flask',
          uuid: '00000000-0000-0000-0000-000000000002',
        },
        provider: makeProvider(),
      })
    })
  })

  await page.goto('/buckets')

  const signIn = page.getByTestId('sign-in-button')
  await expect(signIn).toBeVisible({ timeout: 15_000 })
  await signIn.click()

  await expect(page.getByRole('dialog', { name: /sign in/i })).toBeVisible()
  await expect(page.getByRole('button', { name: 'MetaMask' })).toHaveCount(2)
  expect(duplicateKeyWarnings).toEqual([])
})

test('sign in -> solana wallet does not log duplicate key warnings', async ({
  page,
}) => {
  const duplicateKeyWarnings: Array<string> = []
  page.on('console', (message) => {
    const text = message.text()
    if (text.includes('Encountered two children with the same key')) {
      duplicateKeyWarnings.push(text)
    }
  })

  await page.addInitScript(() => {
    const StandardConnect = 'standard:connect'
    const StandardEvents = 'standard:events'
    const SolanaSignTransaction = 'solana:signTransaction'

    const createWallet = (uuid: string) => {
      const wallet: any = {
        name: 'MetaMask',
        icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>',
        accounts: [],
        features: {},
      }

      wallet.features[StandardEvents] = {
        version: '1.0.0',
        on: () => () => {},
      }

      wallet.features[StandardConnect] = {
        version: '1.0.0',
        connect: () => {
          wallet.accounts = [
            {
              address: '11111111111111111111111111111111',
              publicKey: new Uint8Array(32),
              chains: ['solana:mainnet'],
              features: [SolanaSignTransaction],
            },
          ]
          return Promise.resolve()
        },
      }

      wallet.features[SolanaSignTransaction] = {
        version: '1.0.0',
        supportedTransactionVersions: ['legacy'],
        signTransaction: () => Promise.reject(new Error('not implemented')),
      }

      wallet.version = '1.0.0'
      wallet.chains = ['solana:mainnet']
      wallet.accounts = []
      wallet.uuid = uuid

      return wallet
    }

    ;(navigator as any).wallets = [
      ({ register }: any) => register(createWallet('metamask-1')),
      ({ register }: any) => register(createWallet('metamask-2')),
    ]
  })

  await page.goto('/buckets')

  await page.getByTestId('sign-in-button').click()
  await expect(page.getByRole('dialog', { name: /sign in/i })).toBeVisible()

  await page.getByRole('button', { name: 'Solana Wallet' }).click()

  await expect(
    page.getByRole('heading', { name: /connect a wallet on solana/i }),
  ).toBeVisible()

  await expect(page.getByRole('button', { name: 'MetaMask' })).toHaveCount(1)
  expect(duplicateKeyWarnings).toEqual([])
})
