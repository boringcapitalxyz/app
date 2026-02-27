// @vitest-environment node
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../scripts/db/testDb'
import { runMigrations } from '../../../scripts/db/runMigrations'

import type { Order, OrderStatus } from '@/shared/domain/types'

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

function buildOrder(args: {
  orderId: string
  investmentId: string
  intentsAccountId: string
  kind: 'INVEST' | 'EXIT'
  status: OrderStatus
  now?: Date
}): Order {
  const now = args.now ?? new Date('2026-01-01T00:00:00.000Z')

  if (args.kind === 'INVEST') {
    return {
      id: args.orderId,
      investmentId: args.investmentId,
      bucketId: 'left-curve',
      createdAt: now,
      updatedAt: now,
      status: args.status,
      intentsAccountId: args.intentsAccountId,
      quote: {
        bucketId: 'left-curve',
        fundingTokenId: 'nep141:usdt.tether-token.near',
        kind: 'INVEST',
        spendAmount: '1',
        slippageBps: 50,
        legs: [
          {
            assetId: 'nep141:btc.omft.near',
            weightBps: 10_000,
            spendAmount: '1',
            minOutAmount: '100',
          },
        ],
        disclaimer: 'test',
      },
      swapLegs: [
        {
          destinationAssetId: 'nep141:btc.omft.near',
          depositAddress: 'invest-deposit.near',
          depositType: 'INTENTS',
          fundingTokenId: 'nep141:usdt.tether-token.near',
          amountIn: '1000000',
          amountInFormatted: '1',
          minAmountOut: '100',
          amountOutFormatted: '0.000123',
          status: args.status,
          correlationId: 'cid_invest',
          signature: 'sig_invest',
        },
      ],
    }
  }

  return {
    id: args.orderId,
    investmentId: args.investmentId,
    bucketId: 'left-curve',
    createdAt: now,
    updatedAt: now,
    status: args.status,
    intentsAccountId: args.intentsAccountId,
    quote: {
      bucketId: 'left-curve',
      fundingTokenId: 'nep141:btc.omft.near',
      kind: 'EXIT',
      spendAmount: 'ALL',
      slippageBps: 50,
      legs: [
        {
          assetId: 'nep141:btc.omft.near',
          weightBps: 10_000,
          spendAmount: 'ALL',
        },
      ],
      disclaimer: 'test',
    },
    swapLegs: [
      {
        destinationAssetId: 'nep141:usdt.tether-token.near',
        depositAddress: 'exit-deposit.near',
        depositType: 'INTENTS',
        fundingTokenId: 'nep141:btc.omft.near',
        amountIn: '1000000',
        amountInFormatted: '1',
        minAmountOut: '900000',
        amountOutFormatted: '0.9',
        status: args.status,
        correlationId: 'cid_exit',
        signature: 'sig_exit',
      },
    ],
  }
}

describe('syncOrderStatusFromProvider (worker path)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({
      prefix: 'bucket_vitest_order_status_worker',
    })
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

  beforeEach(() => {
    oneClickStatusMock.mockReset()
  })

  it('moves non-terminal order to SUCCESS, appends status events, and marks INVEST running', async () => {
    oneClickStatusMock.mockResolvedValue({
      correlationId: 'cid_1',
      status: 'SUCCESS',
      updatedAt: '2026-01-01T00:00:10.000Z',
      swapDetails: {
        intentHashes: ['intent_1'],
        nearTxHashes: ['near_tx_1'],
        amountIn: '1000000',
        amountInFormatted: '1',
        amountOut: '222',
        amountOutFormatted: '0.000222',
      },
    })

    const now = new Date('2026-01-01T00:00:00.000Z')
    const orderId = '00000000-0000-0000-0000-000000000401'
    const { upsertUser } = await import('@/server/store/users')
    const { createInvestmentForBucket, getInvestmentById, setPendingOrder } =
      await import('@/server/store/investments')
    const { getAppDb } = await import('@/server/db/appDb')
    const { upsertMockOrder } = await import('@/server/store/orders')
    const { syncOrderStatusFromProvider } =
      await import('@/server/services/orderLifecycle.status')

    await upsertUser({ id: 'user.near', now })
    const investment = await createInvestmentForBucket({
      intentsAccountId: 'user.near',
      bucketId: 'left-curve',
      now,
    })

    await setPendingOrder({
      investmentId: investment.id,
      pendingOrderId: orderId,
      expectedStatus: 'OPEN',
      now,
    })
    await upsertMockOrder(
      buildOrder({
        orderId,
        investmentId: investment.id,
        intentsAccountId: 'user.near',
        kind: 'INVEST',
        status: 'PROCESSING',
        now,
      }),
    )

    const synced = await syncOrderStatusFromProvider({ orderId })
    expect(synced.status).toBe('SUCCESS')
    expect(synced.quote.legs[0]?.estimatedOutAmount).toBe('222')

    const appDb = getAppDb()
    const statusEvents = await appDb
      .selectFrom('v2_order_leg_status_events as event')
      .innerJoin(
        'bucket_order_legs as leg',
        'leg.id',
        'event.bucket_order_leg_id',
      )
      .select([
        'event.status as status',
        'event.amount_out_base as amount_out_base',
        'event.intent_hash as intent_hash',
      ])
      .where('leg.order_id', '=', orderId)
      .execute()
    expect(statusEvents).toHaveLength(1)
    expect(statusEvents[0]).toMatchObject({
      status: 'SUCCESS',
      amount_out_base: '222',
      intent_hash: 'intent_1',
    })

    const ledgerRows = await appDb
      .selectFrom('v2_ledger_transactions')
      .select(['id'])
      .where('order_id', '=', orderId)
      .execute()
    expect(ledgerRows).toHaveLength(1)

    const updatedInvestment = await getInvestmentById(investment.id)
    expect(updatedInvestment?.status).toBe('RUNNING')
    expect(updatedInvestment?.openOrderId).toBe(orderId)
    expect(updatedInvestment?.pendingOrderId).toBeUndefined()
  })

  it('keeps ledger sync idempotent on repeated SUCCESS sync', async () => {
    oneClickStatusMock.mockResolvedValue({
      correlationId: 'cid_2',
      status: 'SUCCESS',
      updatedAt: '2026-01-01T00:00:10.000Z',
      swapDetails: {
        intentHashes: ['intent_2'],
        nearTxHashes: ['near_tx_2'],
        amountIn: '1000000',
        amountInFormatted: '1',
        amountOut: '333',
        amountOutFormatted: '0.000333',
      },
    })

    const now = new Date('2026-01-01T00:00:00.000Z')
    const orderId = '00000000-0000-0000-0000-000000000402'
    const { upsertUser } = await import('@/server/store/users')
    const { createInvestmentForBucket, setPendingOrder } =
      await import('@/server/store/investments')
    const { getAppDb } = await import('@/server/db/appDb')
    const { upsertMockOrder } = await import('@/server/store/orders')
    const { syncOrderStatusFromProvider } =
      await import('@/server/services/orderLifecycle.status')

    await upsertUser({ id: 'user-2.near', now })
    const investment = await createInvestmentForBucket({
      intentsAccountId: 'user-2.near',
      bucketId: 'left-curve',
      now,
    })

    await setPendingOrder({
      investmentId: investment.id,
      pendingOrderId: orderId,
      expectedStatus: 'OPEN',
      now,
    })
    await upsertMockOrder(
      buildOrder({
        orderId,
        investmentId: investment.id,
        intentsAccountId: 'user-2.near',
        kind: 'INVEST',
        status: 'PROCESSING',
        now,
      }),
    )

    await syncOrderStatusFromProvider({ orderId })
    await syncOrderStatusFromProvider({ orderId })

    const appDb = getAppDb()
    const ledgerRows = await appDb
      .selectFrom('v2_ledger_transactions')
      .select(['id'])
      .where('order_id', '=', orderId)
      .execute()
    expect(ledgerRows).toHaveLength(1)
  })

  it('clears pending order for terminal INVEST failure', async () => {
    oneClickStatusMock.mockResolvedValue({
      correlationId: 'cid_fail',
      status: 'FAILED',
      updatedAt: '2026-01-01T00:00:20.000Z',
      swapDetails: {
        refundReason: 'bridge failed',
      },
    })

    const now = new Date('2026-01-01T00:00:00.000Z')
    const orderId = '00000000-0000-0000-0000-000000000403'
    const { upsertUser } = await import('@/server/store/users')
    const { createInvestmentForBucket, getInvestmentById, setPendingOrder } =
      await import('@/server/store/investments')
    const { upsertMockOrder } = await import('@/server/store/orders')
    const { syncOrderStatusFromProvider } =
      await import('@/server/services/orderLifecycle.status')

    await upsertUser({ id: 'user-3.near', now })
    const investment = await createInvestmentForBucket({
      intentsAccountId: 'user-3.near',
      bucketId: 'left-curve',
      now,
    })
    await setPendingOrder({
      investmentId: investment.id,
      pendingOrderId: orderId,
      expectedStatus: 'OPEN',
      now,
    })
    await upsertMockOrder(
      buildOrder({
        orderId,
        investmentId: investment.id,
        intentsAccountId: 'user-3.near',
        kind: 'INVEST',
        status: 'PROCESSING',
        now,
      }),
    )

    const synced = await syncOrderStatusFromProvider({ orderId })
    expect(synced.status).toBe('FAILED')

    const investmentAfter = await getInvestmentById(investment.id)
    expect(investmentAfter?.status).toBe('OPEN')
    expect(investmentAfter?.pendingOrderId).toBeUndefined()
    expect(investmentAfter?.openOrderId).toBeUndefined()

    const { getAppDb } = await import('@/server/db/appDb')
    const appDb = getAppDb()
    const ledgerRows = await appDb
      .selectFrom('v2_ledger_transactions')
      .select(['id'])
      .where('order_id', '=', orderId)
      .execute()
    expect(ledgerRows).toHaveLength(0)
  })

  it('marks RUNNING investment as CLOSED on EXIT success', async () => {
    oneClickStatusMock.mockResolvedValue({
      correlationId: 'cid_exit_success',
      status: 'SUCCESS',
      updatedAt: '2026-01-01T00:00:30.000Z',
      swapDetails: {
        intentHashes: ['intent_exit'],
        nearTxHashes: ['near_tx_exit'],
        amountIn: '1000000',
        amountOut: '900000',
        amountOutFormatted: '0.9',
      },
    })

    const now = new Date('2026-01-01T00:00:00.000Z')
    const openOrderId = '00000000-0000-0000-0000-000000000404'
    const exitOrderId = '00000000-0000-0000-0000-000000000405'
    const { upsertUser } = await import('@/server/store/users')
    const {
      createInvestmentForBucket,
      getInvestmentById,
      markRunningFromOrder,
      setPendingOrder,
    } = await import('@/server/store/investments')
    const { upsertMockOrder } = await import('@/server/store/orders')
    const { syncOrderStatusFromProvider } =
      await import('@/server/services/orderLifecycle.status')

    await upsertUser({ id: 'user-4.near', now })
    const investment = await createInvestmentForBucket({
      intentsAccountId: 'user-4.near',
      bucketId: 'left-curve',
      now,
    })

    const openOrder = buildOrder({
      orderId: openOrderId,
      investmentId: investment.id,
      intentsAccountId: 'user-4.near',
      kind: 'INVEST',
      status: 'SUCCESS',
      now,
    })
    await upsertMockOrder(openOrder)
    await markRunningFromOrder({
      investmentId: investment.id,
      order: {
        ...openOrder,
        status: 'SUCCESS',
      },
      now,
    })

    await setPendingOrder({
      investmentId: investment.id,
      pendingOrderId: exitOrderId,
      expectedStatus: 'RUNNING',
      now,
    })
    await upsertMockOrder(
      buildOrder({
        orderId: exitOrderId,
        investmentId: investment.id,
        intentsAccountId: 'user-4.near',
        kind: 'EXIT',
        status: 'PROCESSING',
        now,
      }),
    )

    const synced = await syncOrderStatusFromProvider({ orderId: exitOrderId })
    expect(synced.status).toBe('SUCCESS')

    const investmentAfter = await getInvestmentById(investment.id)
    expect(investmentAfter?.status).toBe('CLOSED')
    expect(investmentAfter?.closeOrderId).toBe(exitOrderId)
    expect(investmentAfter?.pendingOrderId).toBeUndefined()
  })
})
