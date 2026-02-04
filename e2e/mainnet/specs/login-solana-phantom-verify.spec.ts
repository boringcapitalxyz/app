import { expect, test } from '../fixtures/test'

import {
  ensurePhantomReady,
  phantomApproveConnection,
  phantomApproveTransaction,
} from '../fixtures/phantom'

test('mainnet: solana wallet verify (Phantom)', async ({ page, context }) => {
  if ((process.env.E2E_RUN_SOL ?? '1').trim() !== '1') test.skip()

  test.setTimeout(300_000)

  await ensurePhantomReady(context)

  await page.goto('/baskets/left-curve', { waitUntil: 'domcontentloaded' })

  const signInButton = page.getByTestId('sign-in-button')
  const accountIndicator = page.getByTestId('account-indicator')
  const walletMenu = page.getByRole('dialog', { name: 'Wallet connections' })

  const openWalletMenu = async () => {
    if (!(await walletMenu.isVisible().catch(() => false))) {
      await accountIndicator.click()
    }
    await expect(walletMenu).toBeVisible({ timeout: 60_000 })
  }

  await Promise.race([
    signInButton.waitFor({ state: 'visible', timeout: 60_000 }),
    accountIndicator.waitFor({ state: 'visible', timeout: 60_000 }),
  ])

  // Connect wallet if needed.
  if (await signInButton.isVisible().catch(() => false)) {
    await signInButton.click()

    await page.getByRole('button', { name: /solana wallet/i }).click()
    await expect(
      page.getByRole('heading', { name: /connect a wallet on solana/i }),
    ).toBeVisible({ timeout: 60_000 })

    const phantomButton = page.getByRole('button', { name: /phantom/i })
    const connectApproval = phantomApproveConnection(context, 20_000).catch(
      () => null,
    )
    await phantomButton.click()
    await connectApproval

    await expect(accountIndicator).toBeVisible({ timeout: 60_000 })
  }

  await openWalletMenu()

  // Ensure we're actually testing "VERIFY" (not a pre-existing app session).
  const verifyButton = page.getByRole('button', { name: 'VERIFY' })
  const logOutButton = page.getByRole('button', { name: 'LOG OUT' })
  if (await logOutButton.isVisible().catch(() => false)) {
    await logOutButton.click()
    await expect(verifyButton).toBeVisible({ timeout: 60_000 })
  }

  await expect(verifyButton).toBeEnabled({ timeout: 60_000 })

  const signApproval = phantomApproveTransaction(context, 20_000).catch(
    () => null,
  )
  await verifyButton.click()
  await signApproval

  await expect(page.getByText(/Status:\s*VERIFIED/i)).toBeVisible({
    timeout: 60_000,
  })
  await expect(logOutButton).toBeVisible()

  // Verify session survives a reload.
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(accountIndicator).toBeVisible({ timeout: 60_000 })
  await openWalletMenu()
  await expect(page.getByText(/Status:\s*VERIFIED/i)).toBeVisible({
    timeout: 60_000,
  })
})
