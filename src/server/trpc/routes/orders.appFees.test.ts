import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../../scripts/db/testDb'
import { runMigrations } from '../../../../scripts/db/runMigrations'

import { ordersRouter } from './orders'

import { createTRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'
import { HTTPError } from '@/server/lib/http'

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
    oneClickQuoteMock.mockReset()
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

  it('returns guided invest-preview messaging for tiny or unroutable legs', async () => {
    oneClickQuoteMock.mockReset()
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
    oneClickQuoteMock.mockRejectedValueOnce(
      new HTTPError({
        message:
          'HTTP 400 Bad Request for https://1click.chaindefuser.com/v0/quote: Failed to get quote correlationId=abc',
        status: 400,
        statusText: 'Bad Request',
        url: 'https://1click.chaindefuser.com/v0/quote',
      }),
    )

    const trpc = createTRPCRouter({ orders: ordersRouter })
    const caller = trpc.createCaller(makeTestContext())

    await expect(
      caller.orders.preview({
        bucketId: 'left-curve',
        funding: {
          mode: 'SINGLE',
          fundingTokenId: 'nep141:usdt.tether-token.near',
        },
        spendAmount: '1',
        slippageBps: 50,
        intentsAccountId: 'user.near',
        depositType: 'INTENTS',
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message:
        'Amount too small for one or more routes. Increase amount or reduce split complexity. Try a larger spend amount or fewer funding tokens.',
    })
  })
})
