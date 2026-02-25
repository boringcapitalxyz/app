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

const { oneClickStatusMock, oneClickSubmitDepositTxMock } = vi.hoisted(() => ({
  oneClickStatusMock: vi.fn(),
  oneClickSubmitDepositTxMock: vi.fn(),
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
  oneClickSubmitDepositTx: oneClickSubmitDepositTxMock,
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

function makeAuthedContext(intentsUserId: string) {
  const base = makeTestContext()
  return {
    ...base,
    session: {
      intentsUserId,
      chainType: 'near' as const,
      address: intentsUserId,
    },
  }
}

function buildPendingDepositOrder(args: {
  orderId: string
  investmentId: string
  intentsAccountId: string
  now?: Date
}): Order {
  const now = args.now ?? new Date('2026-01-01T00:00:00.000Z')

  return {
    id: args.orderId,
    investmentId: args.investmentId,
    bucketId: 'left-curve',
    createdAt: now,
    updatedAt: now,
    status: 'PENDING_DEPOSIT',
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
        correlationId: 'cid_submit',
        signature: 'sig_submit',
      },
    ],
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('ordersRouter.pollStatus', { timeout: 30_000 }, () => {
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
        intentHashes: ['intent_1'],
        nearTxHashes: ['near_tx_1'],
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
    const { upsertUser } = await import('@/server/store/users')
    await upsertUser({ id: 'user.near', now })
    const { createInvestmentForBucket } =
      await import('@/server/store/investments')
    const investment = await createInvestmentForBucket({
      intentsAccountId: 'user.near',
      bucketId: 'left-curve',
      now,
    })

    const order: Order = {
      id: orderId,
      investmentId: investment.id,
      bucketId: 'left-curve',
      createdAt: now,
      updatedAt: now,
      status: 'PENDING_DEPOSIT',
      intentsAccountId: 'user.near',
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
    expect(res.openSettledAt?.toISOString()).toBe('2026-01-01T00:00:10.000Z')
    expect(res.openIntentHash).toBe('intent_1')
    expect(res.openTxHash).toBe('near_tx_1')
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
    expect(persisted?.openSettledAt?.toISOString()).toBe(
      '2026-01-01T00:00:10.000Z',
    )
    expect(persisted?.openIntentHash).toBe('intent_1')
    expect(persisted?.openTxHash).toBe('near_tx_1')
    expect(
      (persisted?.swapLegs[0] as any)?.swapDetails?.originChainTxHashes,
    ).toEqual([{ hash: 'h1', explorerUrl: 'u1' }])

    const { getAppDb } = await import('@/server/db/appDb')
    const appDb = getAppDb()

    const statusEvents = await appDb
      .selectFrom('v2_order_leg_status_events')
      .select(['status', 'amount_in_base', 'amount_out_base', 'intent_hash'])
      .execute()

    expect(statusEvents).toHaveLength(1)
    expect(statusEvents[0]).toMatchObject({
      status: 'SUCCESS',
      amount_in_base: '1000000',
      amount_out_base: '222',
      intent_hash: 'intent_1',
    })

    const ledgerTransactions = await appDb
      .selectFrom('v2_ledger_transactions')
      .select(['id', 'source', 'source_ref', 'order_id'])
      .where('order_id', '=', orderId)
      .execute()

    expect(ledgerTransactions).toHaveLength(1)
    expect(ledgerTransactions[0]).toMatchObject({
      source: 'order',
      source_ref: `order:${orderId}:leg:0`,
      order_id: orderId,
    })

    const ledgerEntries = await appDb
      .selectFrom('v2_ledger_entries')
      .select(['token_id', 'delta_base'])
      .where('ledger_transaction_id', '=', ledgerTransactions[0].id)
      .orderBy('token_id', 'asc')
      .execute()

    expect(ledgerEntries).toEqual([
      { token_id: 'nep141:btc.omft.near', delta_base: '222' },
      { token_id: 'nep141:usdt.tether-token.near', delta_base: '-1000000' },
    ])
  })

  it('requires session for submitDepositTx', async () => {
    const trpc = createTRPCRouter({ orders: ordersRouter })
    const caller = trpc.createCaller(makeTestContext())

    await expect(
      caller.orders.submitDepositTx({
        orderId: '00000000-0000-0000-0000-000000000230',
        txHash: 'tx_unauthorized',
      }),
    ).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      message: 'Login required',
    })
  })

  it('rejects submitDepositTx for a non-owner session', async () => {
    oneClickSubmitDepositTxMock.mockReset()

    const now = new Date('2026-01-01T00:00:00.000Z')
    const orderId = '00000000-0000-0000-0000-000000000231'
    const { upsertUser } = await import('@/server/store/users')
    const { createInvestmentForBucket } =
      await import('@/server/store/investments')

    await upsertUser({ id: 'owner.near', now })
    await upsertUser({ id: 'other.near', now })

    const investment = await createInvestmentForBucket({
      intentsAccountId: 'owner.near',
      bucketId: 'left-curve',
      now,
    })
    await upsertMockOrder(
      buildPendingDepositOrder({
        orderId,
        investmentId: investment.id,
        intentsAccountId: 'owner.near',
        now,
      }),
    )

    const trpc = createTRPCRouter({ orders: ordersRouter })
    const caller = trpc.createCaller(makeAuthedContext('other.near'))

    await expect(
      caller.orders.submitDepositTx({
        orderId,
        txHash: 'tx_wrong_owner',
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Connected wallet does not match the investment owner.',
    })
    expect(oneClickSubmitDepositTxMock).not.toHaveBeenCalled()
  })

  it('allows submitDepositTx for the owner session', async () => {
    oneClickSubmitDepositTxMock.mockReset()
    oneClickSubmitDepositTxMock.mockResolvedValue(undefined)

    const now = new Date('2026-01-01T00:00:00.000Z')
    const orderId = '00000000-0000-0000-0000-000000000232'
    const { upsertUser } = await import('@/server/store/users')
    const { createInvestmentForBucket } =
      await import('@/server/store/investments')

    await upsertUser({ id: 'owner.near', now })

    const investment = await createInvestmentForBucket({
      intentsAccountId: 'owner.near',
      bucketId: 'left-curve',
      now,
    })
    await upsertMockOrder(
      buildPendingDepositOrder({
        orderId,
        investmentId: investment.id,
        intentsAccountId: 'owner.near',
        now,
      }),
    )

    const trpc = createTRPCRouter({ orders: ordersRouter })
    const caller = trpc.createCaller(makeAuthedContext('owner.near'))

    const res = await caller.orders.submitDepositTx({
      orderId,
      txHash: 'tx_owner',
    })

    expect(res.status).toBe('KNOWN_DEPOSIT_TX')
    expect(res.depositTxHash).toBe('tx_owner')
    expect(oneClickSubmitDepositTxMock).toHaveBeenCalledWith({
      txHash: 'tx_owner',
      depositAddress: 'deposit.near',
      nearSenderAccount: 'owner.near',
      memo: undefined,
    })
  })

  it('does not overwrite close metadata with an older EXIT order', async () => {
    oneClickStatusMock
      .mockResolvedValueOnce({
        correlationId: 'cid_new',
        status: 'SUCCESS',
        updatedAt: '2026-01-03T00:10:00.000Z',
        swapDetails: {
          intentHashes: ['intent_new'],
          nearTxHashes: ['near_tx_new'],
        },
      })
      .mockResolvedValueOnce({
        correlationId: 'cid_old',
        status: 'SUCCESS',
        updatedAt: '2026-01-02T00:10:00.000Z',
        swapDetails: {
          intentHashes: ['intent_old'],
          nearTxHashes: ['near_tx_old'],
        },
      })

    const investOrderId = '00000000-0000-0000-0000-000000000211'
    const olderExitOrderId = '00000000-0000-0000-0000-000000000212'
    const newerExitOrderId = '00000000-0000-0000-0000-000000000213'

    const openedAt = new Date('2026-01-01T00:00:00.000Z')
    const olderExitCreatedAt = new Date('2026-01-02T00:00:00.000Z')
    const newerExitCreatedAt = new Date('2026-01-03T00:00:00.000Z')
    const { upsertUser } = await import('@/server/store/users')
    await upsertUser({ id: 'user.near', now: openedAt })
    const { createInvestmentForBucket } =
      await import('@/server/store/investments')
    const investment = await createInvestmentForBucket({
      intentsAccountId: 'user.near',
      bucketId: 'left-curve',
      now: openedAt,
    })

    const investOrder: Order = {
      id: investOrderId,
      investmentId: investment.id,
      bucketId: 'left-curve',
      createdAt: openedAt,
      updatedAt: openedAt,
      status: 'SUCCESS',
      intentsAccountId: 'user.near',
      quote: {
        bucketId: 'left-curve',
        fundingTokenId: 'nep141:usdt.tether-token.near',
        kind: 'INVEST',
        spendAmount: '100',
        slippageBps: 50,
        legs: [
          {
            assetId: 'nep141:btc.omft.near',
            weightBps: 10_000,
            spendAmount: '100',
            spendAmountUsd: '100',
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
          status: 'SUCCESS',
          updatedAt: openedAt,
          correlationId: 'cid_invest',
          signature: 'sig_invest',
        },
      ],
    }

    const olderExitOrder: Order = {
      id: olderExitOrderId,
      investmentId: investment.id,
      bucketId: 'left-curve',
      createdAt: olderExitCreatedAt,
      updatedAt: olderExitCreatedAt,
      status: 'PROCESSING',
      intentsAccountId: 'user.near',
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
          depositAddress: 'exit-old.near',
          depositType: 'INTENTS',
          fundingTokenId: 'nep141:btc.omft.near',
          amountIn: '1000000',
          amountInFormatted: '1',
          minAmountOut: '900000',
          amountOutFormatted: '0.9',
          status: 'PROCESSING',
          correlationId: 'cid_old',
          signature: 'sig_old',
        },
      ],
    }

    const newerExitOrder: Order = {
      id: newerExitOrderId,
      investmentId: investment.id,
      bucketId: 'left-curve',
      createdAt: newerExitCreatedAt,
      updatedAt: newerExitCreatedAt,
      status: 'PROCESSING',
      intentsAccountId: 'user.near',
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
          depositAddress: 'exit-new.near',
          depositType: 'INTENTS',
          fundingTokenId: 'nep141:btc.omft.near',
          amountIn: '1000000',
          amountInFormatted: '1',
          minAmountOut: '900000',
          amountOutFormatted: '0.9',
          status: 'PROCESSING',
          correlationId: 'cid_new',
          signature: 'sig_new',
        },
      ],
    }

    await upsertMockOrder(investOrder)
    const { markRunningFromOrder } = await import('@/server/store/investments')
    await markRunningFromOrder({
      investmentId: investment.id,
      order: investOrder,
      now: openedAt,
    })
    await upsertMockOrder(olderExitOrder)
    await upsertMockOrder(newerExitOrder)

    const trpc = createTRPCRouter({ orders: ordersRouter })
    const caller = trpc.createCaller(makeTestContext())

    await caller.orders.pollStatus({ orderId: newerExitOrderId })

    const { getAppDb } = await import('@/server/db/appDb')
    const appDb = getAppDb()
    let persistedInvestment = await appDb
      .selectFrom('investments')
      .select(['close_at', 'close_intent_hash', 'close_tx_hash'])
      .where('id', '=', investment.id)
      .executeTakeFirst()
    const initialCloseAtIso = persistedInvestment?.close_at
      ? new Date(persistedInvestment.close_at).toISOString()
      : null
    expect(initialCloseAtIso).toBe('2026-01-03T00:10:00.000Z')
    expect(persistedInvestment?.close_intent_hash).toBe('intent_new')
    expect(persistedInvestment?.close_tx_hash).toBe('near_tx_new')

    await caller.orders.pollStatus({ orderId: olderExitOrderId })

    persistedInvestment = await appDb
      .selectFrom('investments')
      .select(['close_at', 'close_intent_hash', 'close_tx_hash'])
      .where('id', '=', investment.id)
      .executeTakeFirst()
    const finalCloseAtIso = persistedInvestment?.close_at
      ? new Date(persistedInvestment.close_at).toISOString()
      : null
    expect(finalCloseAtIso).toBe('2026-01-03T00:10:00.000Z')
    expect(persistedInvestment?.close_intent_hash).toBe('intent_new')
    expect(persistedInvestment?.close_tx_hash).toBe('near_tx_new')
  })

  it('does not reopen CLOSED investments when polling an old successful INVEST order', async () => {
    oneClickStatusMock.mockResolvedValue({
      correlationId: 'cid_repoll',
      status: 'SUCCESS',
      updatedAt: '2026-01-03T00:10:00.000Z',
      swapDetails: {
        intentHashes: ['intent_repoll'],
        nearTxHashes: ['near_tx_repoll'],
      },
    })

    const investOrderId = '00000000-0000-0000-0000-000000000221'
    const exitOrderId = '00000000-0000-0000-0000-000000000222'
    const openedAt = new Date('2026-01-01T00:00:00.000Z')
    const closedAt = new Date('2026-01-02T00:00:00.000Z')

    const { upsertUser } = await import('@/server/store/users')
    await upsertUser({ id: 'user.near', now: openedAt })

    const {
      createInvestmentForBucket,
      markClosedFromOrder,
      markRunningFromOrder,
    } = await import('@/server/store/investments')

    const investment = await createInvestmentForBucket({
      intentsAccountId: 'user.near',
      bucketId: 'left-curve',
      now: openedAt,
    })

    const investOrder: Order = {
      id: investOrderId,
      investmentId: investment.id,
      bucketId: 'left-curve',
      createdAt: openedAt,
      updatedAt: openedAt,
      status: 'SUCCESS',
      intentsAccountId: 'user.near',
      quote: {
        bucketId: 'left-curve',
        fundingTokenId: 'nep141:usdt.tether-token.near',
        kind: 'INVEST',
        spendAmount: '100',
        slippageBps: 50,
        legs: [
          {
            assetId: 'nep141:btc.omft.near',
            weightBps: 10_000,
            spendAmount: '100',
            spendAmountUsd: '100',
          },
        ],
        disclaimer: 'test',
      },
      swapLegs: [
        {
          destinationAssetId: 'nep141:btc.omft.near',
          depositAddress: 'invest-repoll.near',
          depositType: 'INTENTS',
          fundingTokenId: 'nep141:usdt.tether-token.near',
          amountIn: '1000000',
          amountInFormatted: '1',
          minAmountOut: '100',
          amountOutFormatted: '0.000123',
          status: 'SUCCESS',
          updatedAt: openedAt,
          correlationId: 'cid_invest_repoll',
          signature: 'sig_invest_repoll',
        },
      ],
      openSettledAt: openedAt,
      openIntentHash: 'intent_open',
      openTxHash: 'near_tx_open',
    }

    const exitOrder: Order = {
      id: exitOrderId,
      investmentId: investment.id,
      bucketId: 'left-curve',
      createdAt: closedAt,
      updatedAt: closedAt,
      status: 'SUCCESS',
      intentsAccountId: 'user.near',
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
          depositAddress: 'exit-repoll.near',
          depositType: 'INTENTS',
          fundingTokenId: 'nep141:btc.omft.near',
          amountIn: '1000000',
          amountInFormatted: '1',
          minAmountOut: '900000',
          amountOutFormatted: '0.9',
          status: 'SUCCESS',
          updatedAt: closedAt,
          correlationId: 'cid_exit_repoll',
          signature: 'sig_exit_repoll',
        },
      ],
      openSettledAt: closedAt,
      openIntentHash: 'intent_close',
      openTxHash: 'near_tx_close',
    }

    await upsertMockOrder(investOrder)
    await markRunningFromOrder({
      investmentId: investment.id,
      order: investOrder,
      now: openedAt,
    })

    await upsertMockOrder(exitOrder)
    await markClosedFromOrder({
      investmentId: investment.id,
      order: exitOrder,
      now: closedAt,
    })

    const { getAppDb } = await import('@/server/db/appDb')
    const appDb = getAppDb()
    const before = await appDb
      .selectFrom('investments')
      .select(['status', 'open_order_id', 'close_order_id', 'close_at'])
      .where('id', '=', investment.id)
      .executeTakeFirstOrThrow()

    expect(before.status).toBe('CLOSED')
    expect(before.open_order_id).toBe(investOrderId)
    expect(before.close_order_id).toBe(exitOrderId)

    const trpc = createTRPCRouter({ orders: ordersRouter })
    const caller = trpc.createCaller(makeTestContext())

    await expect(
      caller.orders.pollStatus({ orderId: investOrderId }),
    ).resolves.toMatchObject({
      id: investOrderId,
      status: 'SUCCESS',
    })

    const after = await appDb
      .selectFrom('investments')
      .select(['status', 'open_order_id', 'close_order_id', 'close_at'])
      .where('id', '=', investment.id)
      .executeTakeFirstOrThrow()

    expect(after.status).toBe('CLOSED')
    expect(after.open_order_id).toBe(investOrderId)
    expect(after.close_order_id).toBe(exitOrderId)
    expect(after.close_at).toEqual(before.close_at)
  })
})
