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
    {
      assetId: 'nep141:btc.omft.near',
      decimals: 8,
      blockchain: 'near',
      symbol: 'BTC',
      price: 100_000,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      assetId: 'nep141:eth.omft.near',
      decimals: 18,
      blockchain: 'near',
      symbol: 'ETH',
      price: 3_000,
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

function buildRebalanceOrder(args: {
  orderId: string
  investmentId: string
  intentsAccountId: string
  status: OrderStatus
  now?: Date
  quoteLegs?: Order['quote']['legs']
  swapLegs?: Order['swapLegs']
}): Order {
  const now = args.now ?? new Date('2026-01-01T00:00:00.000Z')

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
      kind: 'REBALANCE',
      spendAmount: '0.25',
      slippageBps: 50,
      legs: args.quoteLegs ?? [
        {
          assetId: 'nep141:eth.omft.near',
          originAssetId: 'nep141:btc.omft.near',
          weightBps: 10_000,
          spendAmount: '0.25',
          minOutAmount: '400000000000000000',
        },
      ],
      disclaimer: 'test',
    },
    swapLegs: args.swapLegs ?? [
      {
        destinationAssetId: 'nep141:eth.omft.near',
        depositAddress: 'rebalance-deposit.near',
        depositType: 'INTENTS',
        fundingTokenId: 'nep141:btc.omft.near',
        amountIn: '25000000',
        amountInFormatted: '0.25',
        minAmountOut: '400000000000000000',
        amountOutFormatted: '0.5',
        status: args.status,
        correlationId: 'cid_rebalance',
        signature: 'sig_rebalance',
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
  }, 300_000)

  afterAll(async () => {
    const { destroyAppDbForTests } = await import('@/server/db/appDb')
    await destroyAppDbForTests()
    await dropDatabase(db)
  }, 300_000)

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
    const { createInvestmentForBucket, getInvestmentById } =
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
    expect(synced.swapLegs[0]?.executedOutAmount).toBe('222')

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
    const { createInvestmentForBucket } =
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
    const { createInvestmentForBucket, getInvestmentById } =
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
  })

  it('keeps RUNNING lifecycle links unchanged on REBALANCE success', async () => {
    oneClickStatusMock.mockResolvedValue({
      correlationId: 'cid_rebalance_success',
      status: 'SUCCESS',
      updatedAt: '2026-01-01T00:00:40.000Z',
      swapDetails: {
        intentHashes: ['intent_rebalance'],
        nearTxHashes: ['near_tx_rebalance'],
        amountIn: '25000000',
        amountOut: '500000000000000000',
        amountOutFormatted: '0.5',
      },
    })

    const now = new Date('2026-01-01T00:00:00.000Z')
    const openOrderId = '00000000-0000-0000-0000-000000000406'
    const rebalanceOrderId = '00000000-0000-0000-0000-000000000407'
    const { upsertUser } = await import('@/server/store/users')
    const {
      createInvestmentForBucket,
      getInvestmentById,
      markRunningFromOrder,
    } = await import('@/server/store/investments')
    const { getAppDb } = await import('@/server/db/appDb')
    const { upsertMockOrder } = await import('@/server/store/orders')
    const { syncOrderStatusFromProvider } =
      await import('@/server/services/orderLifecycle.status')

    await upsertUser({ id: 'user-5.near', now })
    const investment = await createInvestmentForBucket({
      intentsAccountId: 'user-5.near',
      bucketId: 'left-curve',
      now,
    })

    const openOrder = buildOrder({
      orderId: openOrderId,
      investmentId: investment.id,
      intentsAccountId: 'user-5.near',
      kind: 'INVEST',
      status: 'SUCCESS',
      now,
    })
    await upsertMockOrder(openOrder)
    await markRunningFromOrder({
      investmentId: investment.id,
      order: openOrder,
      now,
    })

    await upsertMockOrder(
      buildRebalanceOrder({
        orderId: rebalanceOrderId,
        investmentId: investment.id,
        intentsAccountId: 'user-5.near',
        status: 'PROCESSING',
        now,
      }),
    )

    const synced = await syncOrderStatusFromProvider({
      orderId: rebalanceOrderId,
    })
    expect(synced.status).toBe('SUCCESS')
    expect(synced.swapLegs[0]?.executedOutAmount).toBe('500000000000000000')

    const appDb = getAppDb()
    const ledgerRows = await appDb
      .selectFrom('v2_ledger_transactions')
      .select(['id'])
      .where('order_id', '=', rebalanceOrderId)
      .execute()
    expect(ledgerRows).toHaveLength(1)

    const investmentAfter = await getInvestmentById(investment.id)
    expect(investmentAfter?.status).toBe('RUNNING')
    expect(investmentAfter?.openOrderId).toBe(openOrderId)
    expect(investmentAfter?.closeOrderId).toBeUndefined()
  })

  it('syncs successful rebalance legs even when the aggregate status is REFUNDED', async () => {
    oneClickStatusMock
      .mockResolvedValueOnce({
        correlationId: 'cid_rebalance_partial_success',
        status: 'SUCCESS',
        updatedAt: '2026-01-01T00:00:50.000Z',
        swapDetails: {
          intentHashes: ['intent_rebalance_partial_success'],
          nearTxHashes: ['near_tx_rebalance_partial_success'],
          amountIn: '15000000',
          amountOut: '500000000000000000',
          amountOutFormatted: '0.5',
        },
      })
      .mockResolvedValueOnce({
        correlationId: 'cid_rebalance_partial_refund',
        status: 'REFUNDED',
        updatedAt: '2026-01-01T00:00:50.000Z',
        swapDetails: {
          refundedAmount: '10000000',
          refundReason: 'solver route failed',
        },
      })

    const now = new Date('2026-01-01T00:00:00.000Z')
    const openOrderId = '00000000-0000-0000-0000-000000000408'
    const rebalanceOrderId = '00000000-0000-0000-0000-000000000409'
    const { upsertUser } = await import('@/server/store/users')
    const {
      createInvestmentForBucket,
      getInvestmentById,
      markRunningFromOrder,
    } = await import('@/server/store/investments')
    const { getAppDb } = await import('@/server/db/appDb')
    const { upsertMockOrder } = await import('@/server/store/orders')
    const { syncOrderStatusFromProvider } =
      await import('@/server/services/orderLifecycle.status')

    await upsertUser({ id: 'user-6.near', now })
    const investment = await createInvestmentForBucket({
      intentsAccountId: 'user-6.near',
      bucketId: 'left-curve',
      now,
    })

    const openOrder = buildOrder({
      orderId: openOrderId,
      investmentId: investment.id,
      intentsAccountId: 'user-6.near',
      kind: 'INVEST',
      status: 'SUCCESS',
      now,
    })
    await upsertMockOrder(openOrder)
    await markRunningFromOrder({
      investmentId: investment.id,
      order: openOrder,
      now,
    })

    await upsertMockOrder(
      buildRebalanceOrder({
        orderId: rebalanceOrderId,
        investmentId: investment.id,
        intentsAccountId: 'user-6.near',
        status: 'PROCESSING',
        now,
        quoteLegs: [
          {
            assetId: 'nep141:eth.omft.near',
            originAssetId: 'nep141:btc.omft.near',
            weightBps: 6000,
            spendAmount: '0.15',
            minOutAmount: '400000000000000000',
          },
          {
            assetId: 'nep141:usdt.tether-token.near',
            originAssetId: 'nep141:btc.omft.near',
            weightBps: 4000,
            spendAmount: '0.10',
            minOutAmount: '9000000',
          },
        ],
        swapLegs: [
          {
            destinationAssetId: 'nep141:eth.omft.near',
            depositAddress: 'rebalance-deposit-success.near',
            depositType: 'INTENTS',
            fundingTokenId: 'nep141:btc.omft.near',
            amountIn: '15000000',
            amountInFormatted: '0.15',
            minAmountOut: '400000000000000000',
            amountOutFormatted: '0.5',
            status: 'PROCESSING',
            correlationId: 'cid_rebalance_success_leg',
            signature: 'sig_rebalance_success_leg',
          },
          {
            destinationAssetId: 'nep141:usdt.tether-token.near',
            depositAddress: 'rebalance-deposit-refund.near',
            depositType: 'INTENTS',
            fundingTokenId: 'nep141:btc.omft.near',
            amountIn: '10000000',
            amountInFormatted: '0.10',
            minAmountOut: '9000000',
            amountOutFormatted: '10',
            status: 'PROCESSING',
            correlationId: 'cid_rebalance_refund_leg',
            signature: 'sig_rebalance_refund_leg',
          },
        ],
      }),
    )

    const synced = await syncOrderStatusFromProvider({
      orderId: rebalanceOrderId,
    })

    expect(synced.status).toBe('REFUNDED')
    expect(synced.swapLegs.map((leg) => leg.status)).toEqual([
      'SUCCESS',
      'REFUNDED',
    ])

    const appDb = getAppDb()
    const statusEvents = await appDb
      .selectFrom('v2_order_leg_status_events as event')
      .innerJoin(
        'bucket_order_legs as leg',
        'leg.id',
        'event.bucket_order_leg_id',
      )
      .select(['leg.leg_index as leg_index', 'event.status as status'])
      .where('leg.order_id', '=', rebalanceOrderId)
      .orderBy('leg.leg_index', 'asc')
      .execute()
    expect(statusEvents).toEqual([
      { leg_index: 0, status: 'SUCCESS' },
      { leg_index: 1, status: 'REFUNDED' },
    ])

    const ledgerRows = await appDb
      .selectFrom('v2_ledger_transactions')
      .select(['id', 'source_ref', 'intent_hash'])
      .where('order_id', '=', rebalanceOrderId)
      .orderBy('source_ref', 'asc')
      .execute()
    expect(ledgerRows).toHaveLength(1)
    expect(ledgerRows[0]).toMatchObject({
      source_ref: `order:${rebalanceOrderId}:leg:0`,
      intent_hash: 'intent_rebalance_partial_success',
    })

    const ledgerEntries = await appDb
      .selectFrom('v2_ledger_entries')
      .select(['token_id', 'delta_base'])
      .where('ledger_transaction_id', '=', ledgerRows[0].id)
      .orderBy('token_id', 'asc')
      .execute()
    expect(ledgerEntries).toEqual([
      { token_id: 'nep141:btc.omft.near', delta_base: '-15000000' },
      { token_id: 'nep141:eth.omft.near', delta_base: '500000000000000000' },
    ])

    const investmentAfter = await getInvestmentById(investment.id)
    expect(investmentAfter?.status).toBe('RUNNING')
    expect(investmentAfter?.openOrderId).toBe(openOrderId)
    expect(investmentAfter?.closeOrderId).toBeUndefined()
  })
})
