import { expect, test } from '../fixtures/test'

import {
  ensurePhantomReady,
  phantomApproveConnection,
  phantomApproveTransaction,
} from '../fixtures/phantom'
import { getMaxUsdc } from '../fixtures/guardrails'
import { sessionPath } from '../fixtures/session'

async function oneClickStatus(params: {
  depositAddress: string
  depositMemo?: string | null
}) {
  const baseUrl = (process.env.ONECLICK_BASE_URL ?? '')
    .trim()
    .replace(/\/$/, '')
  if (!baseUrl) throw new Error('Missing ONECLICK_BASE_URL for 1Click status.')

  const url = new URL(`${baseUrl}/v0/status`)
  url.searchParams.set('depositAddress', params.depositAddress)
  if (params.depositMemo)
    url.searchParams.set('depositMemo', params.depositMemo)

  const headers: Record<string, string> = {}
  const apiKey = (process.env.ONECLICK_API_KEY ?? '')
    .trim()
    .replace(/^"|"$/g, '')
  if (apiKey) headers.authorization = `Bearer ${apiKey}`

  const res = await fetch(url, { headers })
  const text = await res.text()
  if (!res.ok) throw new Error(`1Click status failed (${res.status}): ${text}`)

  return JSON.parse(text)
}

test('mainnet: bucket deposit solana usdt minimum (Phantom)', async ({
  page,
  context,
}) => {
  if ((process.env.E2E_RUN_SOL ?? '1').trim() !== '1') test.skip()

  test.setTimeout(600_000)

  await ensurePhantomReady(context)
  await page.goto('/buckets/left-curve', { waitUntil: 'domcontentloaded' })
  await page
    .screenshot({ path: sessionPath('steps', '01-loaded-bucket.png') })
    .catch(() => {})

  const signInButton = page.getByTestId('sign-in-button')
  const accountIndicator = page.getByTestId('account-indicator')

  await Promise.race([
    signInButton.waitFor({ state: 'visible', timeout: 60_000 }),
    accountIndicator.waitFor({ state: 'visible', timeout: 60_000 }),
  ])

  // Keep the test deterministic: start disconnected.
  if (await accountIndicator.isVisible().catch(() => false)) {
    await accountIndicator.click()
    const disconnectButton = page.getByRole('button', { name: 'DISCONNECT' })
    if (await disconnectButton.isVisible().catch(() => false)) {
      await disconnectButton.click()
    }
    await expect(signInButton).toBeVisible({ timeout: 60_000 })
  }

  await signInButton.click()

  await page.getByRole('button', { name: /solana wallet/i }).click()
  await expect(
    page.getByRole('heading', { name: /connect a wallet on solana/i }),
  ).toBeVisible({ timeout: 30_000 })

  const phantomButton = page.getByRole('button', { name: /phantom/i })
  const connectApproval = phantomApproveConnection(context, 15_000).catch(
    () => null,
  )
  await phantomButton.click()
  await connectApproval

  await expect(accountIndicator).toBeVisible({ timeout: 60_000 })
  await page
    .screenshot({ path: sessionPath('steps', '02-connected.png') })
    .catch(() => {})

  const depositButton = page.getByRole('button', { name: /^Deposit$/ })
  await expect(depositButton).toBeEnabled({ timeout: 60_000 })
  await depositButton.scrollIntoViewIfNeeded()
  await depositButton.click()

  await expect(page.getByRole('dialog', { name: 'Deposit' })).toBeVisible({
    timeout: 60_000,
  })

  await expect(page.getByTestId('deposit-token-symbol')).toBeVisible({
    timeout: 60_000,
  })
  await page.getByTestId('deposit-token-symbol-USDT').click()
  await page.getByTestId('deposit-origin-chain-sol').click()

  const amountInput = page.getByTestId('deposit-amount')
  await amountInput.fill('')
  await page
    .screenshot({ path: sessionPath('steps', '03-form-filled.png') })
    .catch(() => {})

  const quoteButton = page.getByRole('button', { name: /get minimum quote/i })
  await expect(quoteButton).toBeEnabled()
  await quoteButton.click()

  await expect(page.getByTestId('deposit-address')).toBeVisible({
    timeout: 60_000,
  })
  await page
    .screenshot({ path: sessionPath('steps', '04-quote-shown.png') })
    .catch(() => {})

  await expect(amountInput).not.toHaveValue('', { timeout: 60_000 })
  const minAmountText = await amountInput.inputValue()
  const minAmount = Number(minAmountText)
  if (!Number.isFinite(minAmount) || minAmount <= 0) {
    throw new Error(`Invalid minimum amount: ${minAmountText}`)
  }

  const maxUsdc = getMaxUsdc()
  if (minAmount > maxUsdc) {
    throw new Error(
      `Refusing to run: minimum amount (${minAmount}) exceeds E2E_MAX_USDC (${maxUsdc}).`,
    )
  }

  const depositAddress =
    (await page.getByTestId('deposit-address').textContent())?.trim() ?? ''
  if (!depositAddress) throw new Error('Missing deposit address in UI.')

  const memoLabel = page.getByText(/^\s*Memo:/i)
  const depositMemo = (await memoLabel.isVisible().catch(() => false))
    ? (await memoLabel.locator('span').first().textContent())?.trim() || null
    : null

  console.log('[e2e] minimum amount:', minAmountText)
  console.log('[e2e] deposit address:', depositAddress)
  if (depositMemo) console.log('[e2e] deposit memo:', depositMemo)

  const sendButton = page.getByRole('button', { name: /send deposit/i })
  await expect(sendButton).toBeEnabled({ timeout: 60_000 })

  const txApproval = phantomApproveTransaction(context, 15_000).catch(
    () => null,
  )
  await sendButton.click()
  await txApproval
  await page
    .screenshot({ path: sessionPath('steps', '05-send-clicked.png') })
    .catch(() => {})

  const txHash = page.getByText(/tx hash:/i)
  const walletError = page.getByTestId('deposit-wallet-error')
  const submitError = page.getByTestId('deposit-submit-error')

  const outcome = await Promise.any([
    txHash.waitFor({ state: 'visible', timeout: 60_000 }).then(() => 'tx'),
    walletError
      .waitFor({ state: 'visible', timeout: 60_000 })
      .then(() => 'wallet'),
    submitError
      .waitFor({ state: 'visible', timeout: 60_000 })
      .then(() => 'submit'),
  ]).catch(() => 'timeout')

  if (outcome === 'wallet') {
    const msg = (await walletError.textContent())?.trim() ?? ''
    await page
      .screenshot({ path: sessionPath('errors', 'deposit-wallet-error.png') })
      .catch(() => {})
    throw new Error(`Wallet error: ${msg}`)
  }

  if (outcome === 'submit') {
    const msg = (await submitError.textContent())?.trim() ?? ''
    await page
      .screenshot({ path: sessionPath('errors', 'deposit-submit-error.png') })
      .catch(() => {})
    throw new Error(`Submit error: ${msg}`)
  }

  if (outcome !== 'tx') {
    await page
      .screenshot({ path: sessionPath('errors', 'deposit-no-txhash.png') })
      .catch(() => {})
    throw new Error('Timed out waiting for tx hash or an error message.')
  }

  const txHashText = (await txHash.textContent())?.trim() ?? ''
  const sig = txHashText.replace(/^\s*tx hash:\s*/i, '').trim()
  if (sig) console.log('[e2e] tx hash:', sig)

  await expect
    .poll(
      async () => {
        const status = await oneClickStatus({ depositAddress, depositMemo })
        return {
          status: status?.status,
          depositedAmount: status?.swapDetails?.depositedAmount ?? null,
          originChainTxHashes: status?.swapDetails?.originChainTxHashes ?? [],
        }
      },
      { timeout: 480_000, intervals: [5_000, 5_000, 10_000] },
    )
    .toMatchObject({
      depositedAmount: expect.any(String),
    })
})
