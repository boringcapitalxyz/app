// @vitest-environment node
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import pg from 'pg'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../scripts/db/testDb'
import { runMigrations } from '../../../scripts/db/runMigrations'

import type { Order } from '@/shared/domain/types'

const { Client } = pg

function buildOrder(args: {
  orderId: string
  investmentId: string
  intentsAccountId: string
  status: Order['status']
  now: Date
}): Order {
  return {
    id: args.orderId,
    investmentId: args.investmentId,
    bucketId: 'left-curve',
    createdAt: args.now,
    updatedAt: args.now,
    status: args.status,
    intentsAccountId: args.intentsAccountId,
    quote: {
      bucketId: 'left-curve',
      fundingTokenId: 'nep141:wrap.near',
      kind: 'INVEST',
      spendAmount: '1',
      slippageBps: 50,
      legs: [
        {
          assetId: 'nep141:btc.omft.near',
          weightBps: 10_000,
          spendAmount: '1',
        },
      ],
      disclaimer: 'test',
    },
    swapLegs: [
      {
        destinationAssetId: 'nep141:btc.omft.near',
        depositAddress: 'demo-deposit.near',
        depositType: 'INTENTS',
        fundingTokenId: 'nep141:wrap.near',
        amountIn: '1',
        amountInFormatted: '1',
        minAmountOut: '1',
        amountOutFormatted: '1',
        status: args.status,
      },
    ],
  }
}

describe('orders store (postgres)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({ prefix: 'bucket_vitest_orders' })
    process.env.APP_DATABASE_URL = db.databaseUrl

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

  it('upserts and reads back an order with legs', async () => {
    const { upsertMockOrder, getMockOrder } =
      await import('@/server/store/orders')
    const { createInvestmentForBucket } =
      await import('@/server/store/investments')
    const { upsertUser } = await import('@/server/store/users')

    const now = new Date()
    const orderId = randomUUID()
    const intentsAccountId = '0'.repeat(64)
    await upsertUser({ id: intentsAccountId })
    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
    })

    const order: Order = {
      id: orderId,
      investmentId: investment.id,
      bucketId: 'left-curve',
      createdAt: now,
      updatedAt: now,
      status: 'PENDING_DEPOSIT',
      intentsAccountId,
      quote: {
        bucketId: 'left-curve',
        fundingTokenId: 'nep141:wrap.near',
        kind: 'INVEST',
        spendAmount: '1',
        slippageBps: 50,
        legs: [
          {
            assetId: 'nep141:btc.omft.near',
            weightBps: 7000,
            spendAmount: '0.7',
          },
          {
            assetId: 'nep141:eth.omft.near',
            weightBps: 3000,
            spendAmount: '0.3',
          },
        ],
        disclaimer: 'test disclaimer',
      },
      swapLegs: [
        {
          destinationAssetId: 'nep141:btc.omft.near',
          depositAddress: 'demo-deposit.near',
          depositMemo: 'memo-0',
          depositType: 'INTENTS',
          fundingTokenId: 'nep141:wrap.near',
          amountIn: '700',
          amountInFormatted: '0.7',
          minAmountOut: '1',
          amountOutFormatted: '1',
          status: 'PENDING_DEPOSIT',
          correlationId: 'corr-0',
          signature: 'sig-0',
        },
        {
          destinationAssetId: 'nep141:eth.omft.near',
          depositAddress: 'demo-deposit.near',
          depositMemo: 'memo-1',
          depositType: 'INTENTS',
          fundingTokenId: 'nep141:wrap.near',
          amountIn: '300',
          amountInFormatted: '0.3',
          minAmountOut: '1',
          amountOutFormatted: '1',
          status: 'PENDING_DEPOSIT',
          correlationId: 'corr-1',
          signature: 'sig-1',
        },
      ],
    }

    await upsertMockOrder(order)
    const loaded = await getMockOrder(orderId)

    expect(loaded).toBeTruthy()
    expect(loaded?.id).toBe(orderId)
    expect(loaded?.bucketId).toBe('left-curve')
    expect(loaded?.intentsAccountId).toBe(intentsAccountId)
    expect(loaded?.swapLegs).toHaveLength(2)
    expect(loaded?.quote.kind).toBe('INVEST')
    expect(loaded?.quote.legs).toHaveLength(2)
    expect(loaded?.quote.legs[0]?.assetId).toBe('nep141:btc.omft.near')

    const client = new Client({ connectionString: db.databaseUrl })
    await client.connect()
    try {
      const header = await client.query<{ id: string }>(
        'select id from bucket_orders where id = $1',
        [orderId],
      )
      expect(header.rowCount).toBe(1)

      const legs = await client.query<{ count: string }>(
        'select count(*)::text as count from bucket_order_legs where order_id = $1',
        [orderId],
      )
      expect(Number(legs.rows[0]?.count ?? '0')).toBe(2)
    } finally {
      await client.end()
    }
  })

  it('canonicalizes deterministic near aliases when persisting and reading orders', async () => {
    const { upsertMockOrder, getMockOrder } =
      await import('@/server/store/orders')
    const { createInvestmentForBucket } =
      await import('@/server/store/investments')
    const { upsertUser } = await import('@/server/store/users')

    const now = new Date()
    const orderId = randomUUID()
    const intentsAccountId = '9'.repeat(64)
    const legacyAlias = '1cs_v1:near:nep141:zec.omft.near'
    const canonicalId = 'nep141:zec.omft.near'

    await upsertUser({ id: intentsAccountId })
    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
    })

    await upsertMockOrder({
      id: orderId,
      investmentId: investment.id,
      bucketId: 'left-curve',
      createdAt: now,
      updatedAt: now,
      status: 'PENDING_DEPOSIT',
      intentsAccountId,
      quote: {
        bucketId: 'left-curve',
        fundingTokenId: 'nep141:wrap.near',
        kind: 'INVEST',
        spendAmount: '1',
        slippageBps: 50,
        legs: [
          {
            assetId: legacyAlias,
            weightBps: 10_000,
            spendAmount: '1',
          },
        ],
        disclaimer: 'canonicalization test',
      },
      swapLegs: [
        {
          destinationAssetId: legacyAlias,
          depositAddress: 'demo-deposit.near',
          depositType: 'INTENTS',
          fundingTokenId: 'nep141:wrap.near',
          amountIn: '1',
          amountInFormatted: '1',
          minAmountOut: '1',
          amountOutFormatted: '1',
          status: 'PENDING_DEPOSIT',
        },
      ],
    } satisfies Order)

    const loaded = await getMockOrder(orderId)
    expect(loaded?.quote.legs[0]?.assetId).toBe(canonicalId)
    expect(loaded?.swapLegs[0]?.destinationAssetId).toBe(canonicalId)

    const client = new Client({ connectionString: db.databaseUrl })
    await client.connect()
    try {
      const leg = await client.query<{
        quote_asset_id: string
        destination_asset_id: string
      }>(
        `
          select quote_asset_id, destination_asset_id
          from bucket_order_legs
          where order_id = $1
          limit 1
        `,
        [orderId],
      )

      expect(leg.rows[0]?.quote_asset_id).toBe(canonicalId)
      expect(leg.rows[0]?.destination_asset_id).toBe(canonicalId)
    } finally {
      await client.end()
    }
  })

  it('lists orders by account id', async () => {
    const { listOrders } = await import('@/server/store/orders')
    const { upsertUser } = await import('@/server/store/users')
    const intentsAccountId = '0'.repeat(64)
    await upsertUser({ id: intentsAccountId })

    const rows = await listOrders({
      accountId: intentsAccountId,
      limit: 10,
    })
    expect(rows.length).toBeGreaterThanOrEqual(1)
    expect(rows.every((o) => o.intentsAccountId === intentsAccountId)).toBe(
      true,
    )
  })

  it('lists distinct SUCCESS account ids for ledger catch-up with keyset pagination', async () => {
    const now = new Date('2026-02-27T00:00:00.000Z')
    const { upsertMockOrder, listSuccessOrderAccountIdsForLedgerCatchup } =
      await import('@/server/store/orders')
    const { createInvestmentForBucket } =
      await import('@/server/store/investments')
    const { upsertUser } = await import('@/server/store/users')

    const accounts = {
      a: 'catchup-a.near',
      b: 'catchup-b.near',
      c: 'catchup-c.near',
      d: 'catchup-d.near',
    }

    for (const accountId of Object.values(accounts)) {
      await upsertUser({ id: accountId, now })
    }

    const investmentA = await createInvestmentForBucket({
      intentsAccountId: accounts.a,
      bucketId: 'left-curve',
      now,
    })
    const investmentB = await createInvestmentForBucket({
      intentsAccountId: accounts.b,
      bucketId: 'left-curve',
      now,
    })
    const investmentC = await createInvestmentForBucket({
      intentsAccountId: accounts.c,
      bucketId: 'left-curve',
      now,
    })
    const investmentD = await createInvestmentForBucket({
      intentsAccountId: accounts.d,
      bucketId: 'left-curve',
      now,
    })

    await upsertMockOrder(
      buildOrder({
        orderId: randomUUID(),
        investmentId: investmentA.id,
        intentsAccountId: accounts.a,
        status: 'SUCCESS',
        now,
      }),
    )
    await upsertMockOrder(
      buildOrder({
        orderId: randomUUID(),
        investmentId: investmentA.id,
        intentsAccountId: accounts.a,
        status: 'SUCCESS',
        now,
      }),
    )
    await upsertMockOrder(
      buildOrder({
        orderId: randomUUID(),
        investmentId: investmentB.id,
        intentsAccountId: accounts.b,
        status: 'FAILED',
        now,
      }),
    )
    await upsertMockOrder(
      buildOrder({
        orderId: randomUUID(),
        investmentId: investmentB.id,
        intentsAccountId: accounts.b,
        status: 'SUCCESS',
        now,
      }),
    )
    await upsertMockOrder(
      buildOrder({
        orderId: randomUUID(),
        investmentId: investmentC.id,
        intentsAccountId: accounts.c,
        status: 'PROCESSING',
        now,
      }),
    )
    await upsertMockOrder(
      buildOrder({
        orderId: randomUUID(),
        investmentId: investmentD.id,
        intentsAccountId: accounts.d,
        status: 'SUCCESS',
        now,
      }),
    )

    const all = await listSuccessOrderAccountIdsForLedgerCatchup({
      limit: 10,
    })
    expect(all).toEqual([accounts.a, accounts.b, accounts.d])

    const firstPage = await listSuccessOrderAccountIdsForLedgerCatchup({
      limit: 2,
    })
    expect(firstPage).toEqual([accounts.a, accounts.b])

    const secondPage = await listSuccessOrderAccountIdsForLedgerCatchup({
      afterAccountId: firstPage[1],
      limit: 2,
    })
    expect(secondPage).toEqual([accounts.d])
  })

  it('lists orders with latest actor identity via joined query', async () => {
    const { listOrdersWithActorIdentity, upsertMockOrder } =
      await import('@/server/store/orders')
    const { createInvestmentForBucket } =
      await import('@/server/store/investments')
    const { upsertUser, upsertUserIdentity } =
      await import('@/server/store/users')

    const now = new Date('2026-02-20T00:00:00.000Z')

    const withIdentityUserId = 'feed.identity.user'
    await upsertUser({ id: withIdentityUserId, now })
    await upsertUserIdentity({
      userId: withIdentityUserId,
      chainType: 'near',
      address: 'alice-old.near',
      now: new Date('2026-02-18T00:00:00.000Z'),
    })
    await upsertUserIdentity({
      userId: withIdentityUserId,
      chainType: 'evm',
      address: '0xabc0000000000000000000000000000000000123',
      now: new Date('2026-02-19T00:00:00.000Z'),
    })

    const withoutIdentityUserId = 'feed.no.identity.user'
    await upsertUser({ id: withoutIdentityUserId, now })

    const investmentWithIdentity = await createInvestmentForBucket({
      intentsAccountId: withIdentityUserId,
      bucketId: 'left-curve',
      now,
    })
    const investmentWithoutIdentity = await createInvestmentForBucket({
      intentsAccountId: withoutIdentityUserId,
      bucketId: 'left-curve',
      now,
    })

    const withIdentityOrderId = randomUUID()
    const withoutIdentityOrderId = randomUUID()

    await upsertMockOrder({
      id: withIdentityOrderId,
      investmentId: investmentWithIdentity.id,
      bucketId: 'left-curve',
      createdAt: now,
      updatedAt: now,
      status: 'SUCCESS',
      intentsAccountId: withIdentityUserId,
      quote: {
        bucketId: 'left-curve',
        fundingTokenId: 'nep141:wrap.near',
        kind: 'INVEST',
        spendAmount: '5',
        slippageBps: 50,
        legs: [
          {
            assetId: 'nep141:btc.omft.near',
            weightBps: 10_000,
            spendAmount: '5',
          },
        ],
        disclaimer: 'test',
      },
      swapLegs: [
        {
          destinationAssetId: 'nep141:btc.omft.near',
          depositAddress: 'demo-deposit.near',
          depositType: 'INTENTS',
          fundingTokenId: 'nep141:wrap.near',
          amountIn: '5',
          amountInFormatted: '5',
          minAmountOut: '1',
          amountOutFormatted: '1',
          status: 'SUCCESS',
        },
      ],
    } satisfies Order)

    await upsertMockOrder({
      id: withoutIdentityOrderId,
      investmentId: investmentWithoutIdentity.id,
      bucketId: 'left-curve',
      createdAt: now,
      updatedAt: now,
      status: 'SUCCESS',
      intentsAccountId: withoutIdentityUserId,
      quote: {
        bucketId: 'left-curve',
        fundingTokenId: 'nep141:wrap.near',
        kind: 'INVEST',
        spendAmount: '7',
        slippageBps: 50,
        legs: [
          {
            assetId: 'nep141:btc.omft.near',
            weightBps: 10_000,
            spendAmount: '7',
          },
        ],
        disclaimer: 'test',
      },
      swapLegs: [
        {
          destinationAssetId: 'nep141:btc.omft.near',
          depositAddress: 'demo-deposit.near',
          depositType: 'INTENTS',
          fundingTokenId: 'nep141:wrap.near',
          amountIn: '7',
          amountInFormatted: '7',
          minAmountOut: '1',
          amountOutFormatted: '1',
          status: 'SUCCESS',
        },
      ],
    } satisfies Order)

    const rows = await listOrdersWithActorIdentity({ limit: 100 })

    const withIdentity = rows.find(
      (row) => row.order.id === withIdentityOrderId,
    )
    expect(withIdentity?.actorChainType).toBe('evm')
    expect(withIdentity?.actorAddress).toBe(
      '0xabc0000000000000000000000000000000000123',
    )

    const withoutIdentity = rows.find(
      (row) => row.order.id === withoutIdentityOrderId,
    )
    expect(withoutIdentity?.actorChainType).toBe('unknown')
    expect(withoutIdentity?.actorAddress).toBe(withoutIdentityUserId)
  })
})
