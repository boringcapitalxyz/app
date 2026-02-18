import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../../scripts/db/testDb'
import { runMigrations } from '../../../../scripts/db/runMigrations'

import { ordersRouter } from './orders'

import { createTRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'

const { oneClickQuoteMock } = vi.hoisted(() => ({
  oneClickQuoteMock: vi.fn(),
}))

vi.mock('@/server/integrations/oneclick', () => ({
  oneClickQuote: oneClickQuoteMock,
  oneClickTokens: vi.fn(() => [
    {
      assetId: 'nep141:usdt.tether-token.near',
      decimals: 6,
      blockchain: 'near',
      symbol: 'USDT',
      price: 1,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
    },
  ]),
  oneClickSubmitDepositTx: vi.fn(),
  oneClickStatus: vi.fn(),
}))

function makeTestContext() {
  const request = new Request('http://localhost/trpc', {
    headers: {
      host: 'example.com',
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'example.com',
    },
  })
  return createTRPCContext({ request, resHeaders: new Headers() })
}

describe('ordersRouter.preview (appFees)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    const { destroyAppDbForTests } = await import('@/server/db/appDb')
    await destroyAppDbForTests()

    db = await createEphemeralDatabase({ prefix: 'bucket_vitest_orders_fees' })
    process.env.APP_DATABASE_URL = db.databaseUrl
    process.env.ONECLICK_BASE_URL = 'https://example.com'

    process.env.ONECLICK_APP_FEE_RECIPIENT = 'fees.near'
    process.env.ONECLICK_APP_FEE_BPS = '50'

    const { resetServerEnvForTests } = await import('@/server/env')
    resetServerEnvForTests()

    await runMigrations({
      databaseUrl: db.databaseUrl,
      migrationTableSchema: db.kind === 'schema' ? db.dbName : undefined,
    })

    oneClickQuoteMock.mockResolvedValue({
      correlationId: 'cid_1',
      timestamp: '2026-01-01T00:00:00.000Z',
      signature: 'sig_1',
      quote: {
        amountIn: '1000000',
        amountInFormatted: '1',
        amountInUsd: '1.00',
        minAmountIn: '1000000',
        amountOut: '100',
        amountOutFormatted: '0.000001',
        amountOutUsd: '0.50',
        minAmountOut: '90',
        timeEstimate: 30,
      },
    })
  })

  afterAll(async () => {
    const { destroyAppDbForTests } = await import('@/server/db/appDb')
    await destroyAppDbForTests()
    await dropDatabase(db)
  })

  it('includes appFees in 1Click quote requests when configured', async () => {
    const trpc = createTRPCRouter({ orders: ordersRouter })
    const caller = trpc.createCaller(makeTestContext())

    await caller.orders.preview({
      bucketId: 'left-curve',
      funding: {
        mode: 'SINGLE',
        fundingTokenId: 'nep141:usdt.tether-token.near',
      },
      spendAmount: '1',
      slippageBps: 50,
      intentsAccountId: 'user.near',
      depositType: 'INTENTS',
    })

    expect(oneClickQuoteMock).toHaveBeenCalled()

    const firstBody = oneClickQuoteMock.mock.calls[0]?.[0]
    expect(firstBody?.appFees).toEqual([{ recipient: 'fees.near', fee: 50 }])
  })
})
