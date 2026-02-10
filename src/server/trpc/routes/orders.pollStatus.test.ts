import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../../scripts/db/testDb'
import { runMigrations } from '../../../../scripts/db/runMigrations'

import { ordersRouter } from './orders'

import type { Order } from '@/shared/domain/types'

import { getMockOrder, upsertMockOrder } from '@/server/store/orders'
import { createTRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'

const { oneClickStatusMock } = vi.hoisted(() => ({
  oneClickStatusMock: vi.fn(),
}))

vi.mock('@/server/integrations/oneclick', () => ({
  oneClickQuote: vi.fn(),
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
  oneClickStatus: oneClickStatusMock,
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

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('ordersRouter.pollStatus', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({ prefix: 'bucket_vitest_orders' })
    process.env.APP_DATABASE_URL = db.databaseUrl
    process.env.ONECLICK_BASE_URL = 'https://example.com'

    const { resetServerEnvForTests } = await import('@/server/env')
    resetServerEnvForTests()

    await runMigrations({
      databaseUrl: db.databaseUrl,
      migrationTableSchema: db.kind === 'schema' ? db.dbName : undefined,
    })
  })

  afterAll(async () => {
    const { destroyAppDbForTests } = await import('@/server/db/appDb')
    await destroyAppDbForTests()
    await dropDatabase(db)
  })

  it('persists swapDetails.amountOut into quote legs for SUCCESS swaps', async () => {
    oneClickStatusMock.mockResolvedValue({
      correlationId: 'cid_1',
      status: 'SUCCESS',
      updatedAt: '2026-01-01T00:00:10.000Z',
      swapDetails: {
        amountIn: '1000000',
        amountInFormatted: '1',
        amountOut: '222',
        amountOutFormatted: '0.000222',
        slippage: 0.1,
        originChainTxHashes: [{ hash: 'h1', explorerUrl: 'u1' }],
        destinationChainTxHashes: [{ hash: 'h2', explorerUrl: 'u2' }],
      },
    })

    const orderId = '00000000-0000-0000-0000-000000000201'
    const now = new Date('2026-01-01T00:00:00.000Z')

    const order: Order = {
      id: orderId,
      basketId: 'left-curve',
      createdAt: now,
      updatedAt: now,
      status: 'PENDING_DEPOSIT',
      intentsAccountId: 'user.near',
      quote: {
        basketId: 'left-curve',
        fundingTokenId: 'nep141:usdt.tether-token.near',
        kind: 'INVEST',
        spendAmount: '1',
        slippageBps: 50,
        legs: [
          {
            assetId: 'nep141:btc.omft.near',
            weightBps: 10_000,
            spendAmount: '1',
            estimatedOutAmount: '123',
            estimatedOutAmountFormatted: '0.000123',
            minOutAmount: '100',
          },
        ],
        disclaimer: 'test',
      },
      swapLegs: [
        {
          destinationAssetId: 'nep141:btc.omft.near',
          depositAddress: 'deposit.near',
          depositType: 'INTENTS',
          fundingTokenId: 'nep141:usdt.tether-token.near',
          amountIn: '1000000',
          amountInFormatted: '1',
          minAmountOut: '100',
          amountOutFormatted: '0.000123',
          status: 'PENDING_DEPOSIT',
          correlationId: 'cid_1',
          signature: 'sig_1',
        },
      ],
    }

    await upsertMockOrder(order)

    const trpc = createTRPCRouter({ orders: ordersRouter })
    const caller = trpc.createCaller(makeTestContext())

    const res = await caller.orders.pollStatus({ orderId })

    expect(oneClickStatusMock).toHaveBeenCalledWith({
      depositAddress: 'deposit.near',
    })

    expect(res.status).toBe('SUCCESS')
    expect(res.swapLegs[0]?.amountOutFormatted).toBe('0.000222')
    expect(res.quote.legs[0]?.estimatedOutAmount).toBe('222')
    expect(res.quote.legs[0]?.estimatedOutAmountFormatted).toBe('0.000222')
    expect((res.swapLegs[0] as any)?.swapDetails?.originChainTxHashes).toEqual([
      { hash: 'h1', explorerUrl: 'u1' },
    ])
    expect(
      (res.swapLegs[0] as any)?.swapDetails?.destinationChainTxHashes,
    ).toEqual([{ hash: 'h2', explorerUrl: 'u2' }])

    const persisted = await getMockOrder(orderId)
    expect(persisted?.status).toBe('SUCCESS')
    expect(persisted?.swapLegs[0]?.amountOutFormatted).toBe('0.000222')
    expect(persisted?.quote.legs[0]?.estimatedOutAmount).toBe('222')
    expect(persisted?.quote.legs[0]?.estimatedOutAmountFormatted).toBe(
      '0.000222',
    )
    expect(
      (persisted?.swapLegs[0] as any)?.swapDetails?.originChainTxHashes,
    ).toEqual([{ hash: 'h1', explorerUrl: 'u1' }])
  })
})
