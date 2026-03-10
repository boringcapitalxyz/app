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
} from '../../../../scripts/db/testDb'
import { runMigrations } from '../../../../scripts/db/runMigrations'

import { feedRouter } from './feed'

import type { Bucket, Order } from '@/shared/domain/types'
import { createTRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'

const {
  getBucketSeriesMock,
  getTokenDisplayByAssetIdsMock,
  listBucketsMock,
  listOrdersWithActorIdentityMock,
} = vi.hoisted(() => ({
  getBucketSeriesMock: vi.fn(),
  getTokenDisplayByAssetIdsMock: vi.fn(),
  listBucketsMock: vi.fn(),
  listOrdersWithActorIdentityMock: vi.fn(),
}))

vi.mock('@/server/store/orders', () => ({
  listOrdersWithActorIdentity: listOrdersWithActorIdentityMock,
}))

vi.mock('@/server/store/buckets', () => ({
  listBuckets: listBucketsMock,
}))

vi.mock('@/server/services/tokenDisplay', () => ({
  getTokenDisplayByAssetIds: getTokenDisplayByAssetIdsMock,
}))

vi.mock('@/server/services/marketData', () => ({
  getBucketSeries: getBucketSeriesMock,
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

function makeOrder(args: {
  id: string
  investmentId: string
  intentsAccountId: string
  createdAt: Date
  kind: 'INVEST' | 'EXIT'
}): Order {
  return {
    id: args.id,
    investmentId: args.investmentId,
    bucketId: 'left-curve',
    createdAt: args.createdAt,
    updatedAt: args.createdAt,
    status: 'SUCCESS',
    intentsAccountId: args.intentsAccountId,
    quote: {
      bucketId: 'left-curve',
      fundingTokenId: 'nep141:usdt.tether-token.near',
      kind: args.kind,
      spendAmount: '10',
      slippageBps: 50,
      legs: [
        {
          assetId: 'nep141:btc.omft.near',
          weightBps: 10_000,
          spendAmount: '10',
          estimatedOutAmountFormatted: '1',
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
        amountIn: '10',
        amountInFormatted: '10',
        minAmountOut: '9',
        amountOutFormatted: '10',
        status: 'SUCCESS',
      },
    ],
  }
}

describe('feedRouter.list (db)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({
      prefix: 'bucket_vitest_feed',
    })
    process.env.APP_DATABASE_URL = db.databaseUrl

    const { resetServerEnvForTests } = await import('@/server/env')
    resetServerEnvForTests()

    await runMigrations({
      databaseUrl: db.databaseUrl,
      migrationTableSchema: db.kind === 'schema' ? db.dbName : undefined,
    })
  }, 300_000)

  beforeEach(() => {
    listOrdersWithActorIdentityMock.mockReset()
    listBucketsMock.mockReset()
    getTokenDisplayByAssetIdsMock.mockReset()
    getBucketSeriesMock.mockReset()

    listBucketsMock.mockResolvedValue([
      {
        id: 'left-curve',
        name: 'Left Curve',
        description: 'test bucket',
        riskTag: 'custom',
        benchmarkIds: ['bitcoin'],
        components: [
          {
            assetId: 'nep141:btc.omft.near',
            weightBps: 10_000,
          },
        ],
      } satisfies Bucket,
    ])

    getTokenDisplayByAssetIdsMock.mockResolvedValue(
      new Map([
        [
          'nep141:usdt.tether-token.near',
          { symbol: 'USDT', icon: '/static/icons/tokens/usdt-static.svg' },
        ],
        [
          'nep141:btc.omft.near',
          { symbol: 'BTC', icon: '/static/icons/tokens/btc-static.svg' },
        ],
      ]),
    )
    getBucketSeriesMock.mockResolvedValue([
      { t: new Date('2026-02-01T00:00:00.000Z'), valueUsd: 100 },
      { t: new Date('2026-02-02T00:00:00.000Z'), valueUsd: 110 },
    ])
  })

  afterAll(async () => {
    const { destroyAppDbForTests } = await import('@/server/db/appDb')
    await destroyAppDbForTests()
    await dropDatabase(db)
  }, 300_000)

  it('uses joined identity fields from orders store output', async () => {
    listOrdersWithActorIdentityMock.mockResolvedValue([
      {
        order: makeOrder({
          id: '00000000-0000-0000-0000-000000000001',
          investmentId: '00000000-0000-0000-0000-000000000101',
          intentsAccountId: 'user.with.identity',
          createdAt: new Date('2026-02-03T00:00:00.000Z'),
          kind: 'INVEST',
        }),
        actorChainType: 'evm',
        actorAddress: '0xabc0000000000000000000000000000000000123',
      },
      {
        order: makeOrder({
          id: '00000000-0000-0000-0000-000000000002',
          investmentId: '00000000-0000-0000-0000-000000000102',
          intentsAccountId: 'user.without.identity',
          createdAt: new Date('2026-02-02T00:00:00.000Z'),
          kind: 'EXIT',
        }),
        actorChainType: 'unknown',
        actorAddress: 'user.without.identity',
      },
    ])

    const trpc = createTRPCRouter({ feed: feedRouter })
    const caller = trpc.createCaller(makeTestContext())

    const rows = await caller.feed.list({})

    expect(listOrdersWithActorIdentityMock).toHaveBeenCalledWith({
      accountId: undefined,
      limit: 25,
    })

    const withIdentity = rows.find(
      (row) => row.actorAccountId === 'user.with.identity',
    )
    expect(withIdentity?.actorChainType).toBe('evm')
    expect(withIdentity?.actorAddress).toBe(
      '0xabc0000000000000000000000000000000000123',
    )
    expect(withIdentity?.orderSpendAmount).toBe('10')
    expect(withIdentity?.orderFundingTokenSymbol).toBe('USDT')
    expect(withIdentity?.orderFundingTokenIcon).toBe(
      '/static/icons/tokens/usdt-static.svg',
    )
    expect(withIdentity?.bucketCompositionLegs).toEqual([
      {
        assetId: 'nep141:btc.omft.near',
        symbol: 'BTC',
        icon: '/static/icons/tokens/btc-static.svg',
        amount: '1',
      },
    ])
    expect(withIdentity?.orderSoldLegs).toEqual([
      {
        assetId: 'nep141:btc.omft.near',
        symbol: 'BTC',
        icon: '/static/icons/tokens/btc-static.svg',
        amountIn: '10',
      },
    ])

    const withoutIdentity = rows.find(
      (row) => row.actorAccountId === 'user.without.identity',
    )
    expect(withoutIdentity?.actorChainType).toBe('unknown')
    expect(withoutIdentity?.actorAddress).toBe('user.without.identity')
    expect(withoutIdentity?.orderSpendAmount).toBe('1')
    expect(withoutIdentity?.orderFundingTokenSymbol).toBe('USDT')
    expect(withoutIdentity?.orderFundingTokenIcon).toBe(
      '/static/icons/tokens/usdt-static.svg',
    )
    expect(withoutIdentity?.bucketCompositionLegs).toEqual([
      {
        assetId: 'nep141:btc.omft.near',
        symbol: 'BTC',
        icon: '/static/icons/tokens/btc-static.svg',
        amount: '1',
      },
    ])
    expect(withoutIdentity?.orderSoldLegs).toEqual([
      {
        assetId: 'nep141:btc.omft.near',
        symbol: 'BTC',
        icon: '/static/icons/tokens/btc-static.svg',
        amountIn: '10',
      },
    ])
  })
})
