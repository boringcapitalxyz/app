import fs from 'node:fs'
import { randomUUID } from 'node:crypto'

import { expect, test } from '@playwright/test'
import pg from 'pg'

import { signJwtHs256 } from '../src/server/utils/jwt'
import type { Page } from '@playwright/test'

const MOCK_SOLANA_ADDRESS = '11111111111111111111111111111111'
const MOCK_INTENTS_ACCOUNT_ID = '0'.repeat(64)
const SESSION_COOKIE_NAME = 'boringcompany_session'

function stripOptionalQuotes(value: string): string {
  const trimmed = value.trim()
  const isDoubleQuoted = trimmed.startsWith('"') && trimmed.endsWith('"')
  const isSingleQuoted = trimmed.startsWith("'") && trimmed.endsWith("'")
  if (isDoubleQuoted || isSingleQuoted) return trimmed.slice(1, -1)
  return trimmed
}

function readDotenvValue(key: string): string | undefined {
  const envPath = `${process.cwd()}/.env`
  if (!fs.existsSync(envPath)) return undefined

  const text = fs.readFileSync(envPath, 'utf-8')
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    const k = trimmed.slice(0, eq).trim()
    if (k !== key) continue
    const rawValue = trimmed.slice(eq + 1).trim()
    return stripOptionalQuotes(rawValue)
  }
  return undefined
}

function getAppDatabaseUrl(): string {
  const infoPath = process.env.E2E_DB_INFO_PATH
  if (infoPath && fs.existsSync(infoPath)) {
    const raw = fs.readFileSync(infoPath, 'utf-8')
    const parsed = JSON.parse(raw) as { databaseUrl?: unknown }
    const url = typeof parsed.databaseUrl === 'string' ? parsed.databaseUrl : ''
    if (url) return url
  }

  const direct =
    process.env.APP_DATABASE_URL ?? readDotenvValue('APP_DATABASE_URL') ?? ''
  if (direct) return direct

  throw new Error('Missing app database URL.')
}

function getAppJwtSecret(): string {
  const direct =
    process.env.APP_JWT_SECRET ?? readDotenvValue('APP_JWT_SECRET') ?? ''
  if (direct) return direct
  throw new Error('Missing APP_JWT_SECRET.')
}

function buildSessionCookieValue(args: {
  intentsUserId: string
  chainType: 'solana'
  address: string
}): string {
  const nowSec = Math.floor(Date.now() / 1000)
  return signJwtHs256(
    {
      sub: args.intentsUserId,
      chainType: args.chainType,
      address: args.address,
      iat: nowSec,
      exp: nowSec + 60 * 60,
      jti: randomUUID(),
    },
    getAppJwtSecret(),
  )
}

async function configureServerEnv() {
  process.env.APP_DATABASE_URL = getAppDatabaseUrl()
  process.env.ONECLICK_BASE_URL = `http://127.0.0.1:${
    process.env.PW_DB_ONECLICK_PORT ?? '3738'
  }`
  process.env.ONECLICK_API_KEY = 'mock'

  const { resetServerEnvForTests } = await import('../src/server/env')
  resetServerEnvForTests()
}

async function seedRunningInvestment() {
  await configureServerEnv()

  const intentsAccountId = MOCK_INTENTS_ACCOUNT_ID
  const ownerAddress = MOCK_SOLANA_ADDRESS
  const now = new Date('2026-03-01T00:00:00.000Z')

  const [
    { upsertUser },
    { getBucketById },
    { createInvestmentForBucket, markRunningFromOrder },
    { upsertMockOrder },
    { syncOrderLedgerFromOrder },
    { getAppDb },
    { buildRebalancePlan },
  ] = await Promise.all([
    import('../src/server/store/users'),
    import('../src/server/store/buckets'),
    import('../src/server/store/investments'),
    import('../src/server/store/orders'),
    import('../src/server/services/orderLedger'),
    import('../src/server/db/appDb'),
    import('../src/server/services/rebalancePlan'),
  ])

  await upsertUser({ id: intentsAccountId, now })
  const bucketRecord = await getBucketById('left-curve')
  if (!bucketRecord) {
    throw new Error('left-curve bucket not found')
  }

  const components = bucketRecord.bucket.components.slice(0, 2)
  if (components.length < 2) {
    throw new Error('left-curve bucket needs at least two components')
  }

  const assetA = components[0]
  const assetB = components[1]

  const investment = await createInvestmentForBucket({
    intentsAccountId,
    bucketId: 'left-curve',
    now,
  })

  const appDb = getAppDb()
  await appDb
    .insertInto('v2_tokens')
    .values([
      {
        token_id: assetA.assetId,
        chain_type: 'near',
        contract_address: null,
        decimals: 6,
        symbol: 'TOKA',
        name: 'Token A',
        icon_url: null,
        coingecko_id: null,
        source: 'manual',
        updated_at: now.toISOString(),
      },
      {
        token_id: assetB.assetId,
        chain_type: 'near',
        contract_address: null,
        decimals: 6,
        symbol: 'TOKB',
        name: 'Token B',
        icon_url: null,
        coingecko_id: null,
        source: 'manual',
        updated_at: now.toISOString(),
      },
    ])
    .onConflict((oc) => oc.column('token_id').doNothing())
    .execute()

  await appDb
    .insertInto('v2_token_price_points')
    .values([
      {
        token_id: assetA.assetId,
        interval: '1d',
        t: now.toISOString(),
        price_usd: '10',
        source: 'manual',
        fetched_at: now.toISOString(),
      },
      {
        token_id: assetB.assetId,
        interval: '1d',
        t: now.toISOString(),
        price_usd: '10',
        source: 'manual',
        fetched_at: now.toISOString(),
      },
    ])
    .onConflict((oc) =>
      oc.columns(['token_id', 'interval', 't', 'source']).doUpdateSet({
        price_usd: '10',
        fetched_at: now.toISOString(),
      }),
    )
    .execute()

  const openOrderId = crypto.randomUUID()
  const openOrder = {
    id: openOrderId,
    investmentId: investment.id,
    bucketId: investment.bucketId,
    createdAt: now,
    updatedAt: now,
    status: 'SUCCESS' as const,
    intentsAccountId,
    quote: {
      bucketId: investment.bucketId,
      fundingTokenId: 'nep141:usdt.tether-token.near',
      kind: 'INVEST' as const,
      spendAmount: '100',
      slippageBps: 50,
      legs: [
        {
          assetId: assetA.assetId,
          weightBps: assetA.weightBps,
          spendAmount: '90',
          estimatedOutAmount: '9000000',
          estimatedOutAmountFormatted: '9',
        },
        {
          assetId: assetB.assetId,
          weightBps: assetB.weightBps,
          spendAmount: '10',
          estimatedOutAmount: '1000000',
          estimatedOutAmountFormatted: '1',
        },
      ],
      disclaimer: 'seeded open order',
    },
    swapLegs: [
      {
        destinationAssetId: assetA.assetId,
        depositAddress: 'rebalance-open-a.near',
        fundingTokenId: 'nep141:usdt.tether-token.near',
        amountIn: '90000000',
        amountInFormatted: '90',
        minAmountOut: '8800000',
        quotedOutAmountFormatted: '9',
        executedOutAmount: '9000000',
        executedOutAmountFormatted: '9',
        status: 'SUCCESS' as const,
        updatedAt: now,
        correlationId: 'seed-open-a',
        signature: 'seed-open-a',
        swapDetails: {
          amountIn: '90000000',
          amountInFormatted: '90',
          amountOut: '9000000',
          amountOutFormatted: '9',
          intentHashes: ['seed-open-intent-a'],
          nearTxHashes: ['seed-open-tx-a'],
        },
      },
      {
        destinationAssetId: assetB.assetId,
        depositAddress: 'rebalance-open-b.near',
        fundingTokenId: 'nep141:usdt.tether-token.near',
        amountIn: '10000000',
        amountInFormatted: '10',
        minAmountOut: '950000',
        quotedOutAmountFormatted: '1',
        executedOutAmount: '1000000',
        executedOutAmountFormatted: '1',
        status: 'SUCCESS' as const,
        updatedAt: now,
        correlationId: 'seed-open-b',
        signature: 'seed-open-b',
        swapDetails: {
          amountIn: '10000000',
          amountInFormatted: '10',
          amountOut: '1000000',
          amountOutFormatted: '1',
          intentHashes: ['seed-open-intent-b'],
          nearTxHashes: ['seed-open-tx-b'],
        },
      },
    ],
    openSettledAt: now,
    openIntentHash: 'seed-open-intent',
    openTxHash: 'seed-open-tx',
  }

  await upsertMockOrder(openOrder)
  await markRunningFromOrder({
    investmentId: investment.id,
    order: openOrder,
    now,
  })
  await syncOrderLedgerFromOrder({ order: openOrder })

  const beforePlan = await buildRebalancePlan({ investmentId: investment.id })

  return {
    investmentId: investment.id,
    openOrderId,
    intentsAccountId,
    ownerAddress,
    beforeDriftUsd: beforePlan.totalDriftUsd,
  }
}

async function installMockSolanaWallet(page: Page) {
  await page.addInitScript(() => {
    const StandardConnect = 'standard:connect'
    const StandardEvents = 'standard:events'
    const SolanaSignTransaction = 'solana:signTransaction'
    const SolanaSignMessage = 'solana:signMessage'

    const createWallet = () => {
      const wallet: any = {
        name: 'Mock Solana Wallet',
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
          const account = {
            address: '11111111111111111111111111111111',
            publicKey: new Uint8Array(32),
            chains: ['solana:mainnet'],
            features: [SolanaSignTransaction, SolanaSignMessage],
          }

          wallet.accounts = [account]
          return Promise.resolve()
        },
      }

      wallet.features[SolanaSignTransaction] = {
        version: '1.0.0',
        supportedTransactionVersions: ['legacy'],
        signTransaction: () => Promise.reject(new Error('not implemented')),
      }

      wallet.features[SolanaSignMessage] = {
        version: '1.0.0',
        signMessage: (...inputs: Array<any>) => {
          const signature = new Uint8Array(64)
          signature.fill(7)
          return Promise.resolve(
            inputs.map((i) => ({
              signedMessage: i.message,
              signature,
              signatureType: 'ed25519',
            })),
          )
        },
      }

      wallet.version = '1.0.0'
      wallet.chains = ['solana:mainnet']
      wallet.accounts = []
      wallet.uuid = 'mock-solana-wallet'

      return wallet
    }

    ;(navigator as any).wallets = [
      ({ register }: any) => register(createWallet()),
    ]
  })
}

async function signInWithMockWallet(page: Page) {
  await installMockSolanaWallet(page)
  await page.goto('/')
  await page.getByTestId('sign-in-button').click()
  await page.getByRole('button', { name: 'Solana Wallet' }).click()
  await page.getByRole('button', { name: 'Mock Solana Wallet' }).click()
  await expect(page.getByTestId('account-indicator')).toBeVisible({
    timeout: 30_000,
  })
  await page.context().addCookies([
    {
      name: SESSION_COOKIE_NAME,
      value: buildSessionCookieValue({
        intentsUserId: MOCK_INTENTS_ACCOUNT_ID,
        chainType: 'solana',
        address: MOCK_SOLANA_ADDRESS,
      }),
      url: page.url(),
      httpOnly: true,
      sameSite: 'Lax',
    },
  ])
  await page.reload()
  await expect(page.getByTestId('account-indicator')).toBeVisible({
    timeout: 30_000,
  })
  await page.getByTestId('account-indicator').click()
  const walletDialog = page.getByRole('dialog', {
    name: /wallet connections/i,
  })
  await expect(walletDialog).toBeVisible({ timeout: 10_000 })
  await expect(
    walletDialog.getByRole('button', { name: /^LOG OUT$/ }),
  ).toBeVisible({
    timeout: 30_000,
  })
  await page.keyboard.press('Escape')
}

test('db-e2e: rebalance running investment keeps lifecycle links stable and writes ledger rows', async ({
  page,
  request,
}) => {
  const seeded = await seedRunningInvestment()
  await signInWithMockWallet(page)

  await page.goto(`/portfolio/investments/${seeded.investmentId}`)
  const rebalanceButton = page.getByRole('button', { name: /rebalance/i })
  await expect(rebalanceButton).toBeVisible({ timeout: 60_000 })
  await rebalanceButton.click()

  await expect(
    page.getByRole('heading', { name: 'REBALANCE POSITION' }),
  ).toBeVisible({ timeout: 60_000 })
  const confirmButton = page.getByRole('button', {
    name: /confirm rebalance/i,
  })
  await expect(confirmButton).toBeEnabled({ timeout: 60_000 })
  await confirmButton.click()

  await expect(page.getByText(/order in progress:/i)).toBeVisible({
    timeout: 60_000,
  })

  const client = new pg.Client({ connectionString: getAppDatabaseUrl() })
  await client.connect()

  try {
    const preparedDrafts = await client.query(
      'select id, kind from order_execution_drafts where investment_id = $1',
      [seeded.investmentId],
    )
    expect(preparedDrafts.rowCount).toBe(0)

    const latestRebalanceRows = await client.query<{
      id: string
    }>(
      `select id
       from bucket_orders
       where investment_id = $1
         and kind = 'REBALANCE'
       order by created_at desc
       limit 1`,
      [seeded.investmentId],
    )
    expect(latestRebalanceRows.rowCount).toBe(1)
    const orderId = latestRebalanceRows.rows[0]?.id ?? ''
    expect(orderId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    )

    const orderRows = await client.query<{
      id: string
      kind: string
      status: string
      funding_token_id: string
      investment_id: string
    }>(
      'select id, kind, status, funding_token_id, investment_id from bucket_orders where id = $1',
      [orderId],
    )
    expect(orderRows.rowCount).toBe(1)
    expect(orderRows.rows[0]?.kind).toBe('REBALANCE')
    expect(orderRows.rows[0]?.status).toBe('PENDING_DEPOSIT')
    expect(orderRows.rows[0]?.investment_id).toBe(seeded.investmentId)
    expect(orderRows.rows[0]?.funding_token_id).toBeTruthy()

    const legRows = await client.query<{
      leg_index: number
      origin_asset_id: string
      destination_asset_id: string
      deposit_address: string
      amount_in: string
    }>(
      `select leg_index, origin_asset_id, destination_asset_id, deposit_address, amount_in
       from bucket_order_legs
       where order_id = $1
       order by leg_index asc`,
      [orderId],
    )
    expect(legRows.rowCount).toBeGreaterThan(0)

    for (const [idx, leg] of legRows.rows.entries()) {
      await request.post(
        `http://127.0.0.1:${process.env.PW_DB_ONECLICK_PORT ?? '3738'}/__mock/status`,
        {
          data: {
            depositAddress: leg.deposit_address,
            status: 'SUCCESS',
            swapDetails: {
              amountIn: leg.amount_in,
              amountInFormatted: leg.amount_in,
              amountOut: String(5000000 + idx * 1000000),
              amountOutFormatted: String(5 + idx),
              intentHashes: [`rebalance-intent-${idx}`],
              nearTxHashes: [`rebalance-near-tx-${idx}`],
            },
          },
        },
      )
    }

    await configureServerEnv()
    const [{ syncOrderStatusFromProvider }, { buildRebalancePlan }] =
      await Promise.all([
        import('../src/server/services/orderLifecycle.status'),
        import('../src/server/services/rebalancePlan'),
      ])

    const synced = await syncOrderStatusFromProvider({ orderId })
    expect(synced.status).toBe('SUCCESS')

    const successOrder = await client.query<{ status: string }>(
      'select status from bucket_orders where id = $1',
      [orderId],
    )
    expect(successOrder.rows[0]?.status).toBe('SUCCESS')

    const statusEvents = await client.query(
      `select e.status
       from bucket_order_legs l
       join v2_order_leg_status_events e
         on e.bucket_order_leg_id = l.id
       where l.order_id = $1`,
      [orderId],
    )
    expect(statusEvents.rowCount).toBeGreaterThan(0)

    const ledgerRows = await client.query(
      'select id from v2_ledger_transactions where order_id = $1',
      [orderId],
    )
    expect(ledgerRows.rowCount).toBe(legRows.rowCount)

    const investmentRow = await client.query<{
      status: string
      open_order_id: string
      close_order_id: string | null
    }>(
      'select status, open_order_id, close_order_id from investments where id = $1',
      [seeded.investmentId],
    )
    expect(investmentRow.rows[0]?.status).toBe('RUNNING')
    expect(investmentRow.rows[0]?.open_order_id).toBe(seeded.openOrderId)
    expect(investmentRow.rows[0]?.close_order_id).toBeNull()

    const afterPlan = await buildRebalancePlan({
      investmentId: seeded.investmentId,
    })
    expect(afterPlan.totalDriftUsd).toBeLessThan(seeded.beforeDriftUsd)

    await page.reload()
    await expect(page.getByText(/order in progress:/i)).toHaveCount(0, {
      timeout: 30_000,
    })
    await expect(page.getByRole('button', { name: /rebalance/i })).toBeVisible({
      timeout: 30_000,
    })
  } finally {
    await client.end()
  }
})
