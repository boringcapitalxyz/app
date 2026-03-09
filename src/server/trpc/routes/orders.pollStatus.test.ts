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

describe('ordersRouter.getPersistedSnapshot', { timeout: 30_000 }, () => {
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

  it('returns persisted order snapshot without provider calls or side effects', async () => {
    oneClickStatusMock.mockReset()

    const now = new Date('2026-01-01T00:00:00.000Z')
    const orderId = '00000000-0000-0000-0000-000000000201'
    const { upsertUser } = await import('@/server/store/users')
    const { createInvestmentForBucket } =
      await import('@/server/store/investments')
    const { getAppDb } = await import('@/server/db/appDb')

    await upsertUser({ id: 'user.near', now })
    const investment = await createInvestmentForBucket({
      intentsAccountId: 'user.near',
      bucketId: 'left-curve',
      now,
    })
    await upsertMockOrder(
      buildPendingDepositOrder({
        orderId,
        investmentId: investment.id,
        intentsAccountId: 'user.near',
        now,
      }),
    )

    const appDb = getAppDb()
    const beforeHeader = await appDb
      .selectFrom('bucket_orders')
      .select(['updated_at'])
      .where('id', '=', orderId)
      .executeTakeFirstOrThrow()
    const beforeStatusEvents = await appDb
      .selectFrom('v2_order_leg_status_events')
      .select(({ fn }) => fn.countAll<number>().as('count'))
      .executeTakeFirstOrThrow()
    const beforeLedger = await appDb
      .selectFrom('v2_ledger_transactions')
      .select(({ fn }) => fn.countAll<number>().as('count'))
      .executeTakeFirstOrThrow()

    const trpc = createTRPCRouter({ orders: ordersRouter })
    const caller = trpc.createCaller(makeTestContext())

    const res = await caller.orders.getPersistedSnapshot({ orderId })

    expect(oneClickStatusMock).not.toHaveBeenCalled()
    expect(res.id).toBe(orderId)
    expect(res.status).toBe('PENDING_DEPOSIT')

    const persisted = await getMockOrder(orderId)
    expect(persisted?.updatedAt.toISOString()).toBe(now.toISOString())

    const afterHeader = await appDb
      .selectFrom('bucket_orders')
      .select(['updated_at'])
      .where('id', '=', orderId)
      .executeTakeFirstOrThrow()
    const afterStatusEvents = await appDb
      .selectFrom('v2_order_leg_status_events')
      .select(({ fn }) => fn.countAll<number>().as('count'))
      .executeTakeFirstOrThrow()
    const afterLedger = await appDb
      .selectFrom('v2_ledger_transactions')
      .select(({ fn }) => fn.countAll<number>().as('count'))
      .executeTakeFirstOrThrow()

    expect(new Date(afterHeader.updated_at).toISOString()).toBe(
      new Date(beforeHeader.updated_at).toISOString(),
    )
    expect(Number(afterStatusEvents.count)).toBe(
      Number(beforeStatusEvents.count),
    )
    expect(Number(afterLedger.count)).toBe(Number(beforeLedger.count))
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
      cause: {
        appError: {
          machine: {
            domain: 'AUTH',
            reason: 'LOGIN_REQUIRED',
          },
        },
      },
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
      cause: {
        appError: {
          machine: {
            domain: 'INVESTMENT',
            reason: 'OWNER_MISMATCH',
          },
          debug: {
            entityId: investment.id,
          },
        },
      },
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
})
