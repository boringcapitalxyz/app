import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../../scripts/db/testDb'
import { runMigrations } from '../../../../scripts/db/runMigrations'

import { leaderboardRouter } from './leaderboard'

import type { Order } from '@/shared/domain/types'
import { upsertMockOrder } from '@/server/store/orders'
import { createTRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'

const { getBucketSeriesMock } = vi.hoisted(() => ({
  getBucketSeriesMock: vi.fn(),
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

function makeInvestOrder(args: {
  id: string
  investmentId: string
  intentsAccountId: string
  createdAt: Date
  openSettledAt: Date
  spendUsd: string
}): Order {
  return {
    id: args.id,
    investmentId: args.investmentId,
    bucketId: 'left-curve',
    createdAt: args.createdAt,
    updatedAt: args.openSettledAt,
    status: 'SUCCESS',
    intentsAccountId: args.intentsAccountId,
    quote: {
      bucketId: 'left-curve',
      fundingTokenId: 'nep141:usdt.tether-token.near',
      kind: 'INVEST',
      spendAmount: args.spendUsd,
      slippageBps: 50,
      legs: [
        {
          assetId: 'nep141:btc.omft.near',
          weightBps: 10_000,
          spendAmount: args.spendUsd,
          spendAmountUsd: args.spendUsd,
          estimatedOutAmount: '1000',
        },
      ],
      disclaimer: 'test',
    },
    openSettledAt: args.openSettledAt,
    openIntentHash: `${args.id}_intent`,
    openTxHash: `${args.id}_tx`,
    openBlockHeight: 100,
    openBlockTimestamp: args.openSettledAt,
    swapLegs: [
      {
        destinationAssetId: 'nep141:btc.omft.near',
        depositAddress: 'deposit.near',
        depositType: 'INTENTS',
        fundingTokenId: 'nep141:usdt.tether-token.near',
        amountIn: '1000000',
        amountInFormatted: args.spendUsd,
        minAmountOut: '900',
        amountOutFormatted: '1000',
        status: 'SUCCESS',
        updatedAt: args.openSettledAt,
        correlationId: `${args.id}_cid`,
        signature: `${args.id}_sig`,
      },
    ],
  }
}

function makeExitOrder(args: {
  id: string
  investmentId: string
  intentsAccountId: string
  createdAt: Date
  openSettledAt: Date
}): Order {
  return {
    id: args.id,
    investmentId: args.investmentId,
    bucketId: 'left-curve',
    createdAt: args.createdAt,
    updatedAt: args.openSettledAt,
    status: 'SUCCESS',
    intentsAccountId: args.intentsAccountId,
    quote: {
      bucketId: 'left-curve',
      fundingTokenId: 'nep141:usdt.tether-token.near',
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
    openSettledAt: args.openSettledAt,
    openIntentHash: `${args.id}_intent`,
    openTxHash: `${args.id}_tx`,
    openBlockHeight: 200,
    openBlockTimestamp: args.openSettledAt,
    swapLegs: [
      {
        destinationAssetId: 'nep141:usdt.tether-token.near',
        depositAddress: 'deposit.near',
        depositType: 'INTENTS',
        fundingTokenId: 'nep141:btc.omft.near',
        amountIn: '1000',
        amountInFormatted: '1000',
        minAmountOut: '900',
        amountOutFormatted: '900',
        status: 'SUCCESS',
        updatedAt: args.openSettledAt,
        correlationId: `${args.id}_cid`,
        signature: `${args.id}_sig`,
      },
    ],
  }
}

describe('leaderboardRouter.list (db)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>
  let seeded: {
    openDraftId: string
    runningHighId: string
    runningLowId: string
    closedGainId: string
    closedLossId: string
  }

  beforeAll(async () => {
    db = await createEphemeralDatabase({
      prefix: 'bucket_vitest_leaderboard',
    })
    process.env.APP_DATABASE_URL = db.databaseUrl

    const { resetServerEnvForTests } = await import('@/server/env')
    resetServerEnvForTests()

    await runMigrations({
      databaseUrl: db.databaseUrl,
      migrationTableSchema: db.kind === 'schema' ? db.dbName : undefined,
    })

    getBucketSeriesMock.mockResolvedValue([
      { t: new Date('2026-01-01T00:00:00.000Z'), valueUsd: 100 },
      { t: new Date('2026-01-02T00:00:00.000Z'), valueUsd: 110 },
      { t: new Date('2026-01-03T00:00:00.000Z'), valueUsd: 90 },
      { t: new Date('2026-01-04T00:00:00.000Z'), valueUsd: 150 },
      { t: new Date('2026-01-05T00:00:00.000Z'), valueUsd: 120 },
    ])

    const now = new Date('2026-01-01T00:00:00.000Z')
    const { upsertUser, upsertUserIdentity } =
      await import('@/server/store/users')
    const {
      createInvestmentForBucket,
      markClosedFromOrder,
      markRunningFromOrder,
    } = await import('@/server/store/investments')

    await upsertUser({ id: 'leader.open', now })
    await upsertUser({ id: 'leader.running.high', now })
    await upsertUser({ id: 'leader.running.low', now })
    await upsertUser({ id: 'leader.closed.gain', now })
    await upsertUser({ id: 'leader.closed.loss', now })

    await upsertUserIdentity({
      userId: 'leader.running.high',
      chainType: 'evm',
      address: '0xabc0000000000000000000000000000000000123',
      now,
    })
    await upsertUserIdentity({
      userId: 'leader.running.low',
      chainType: 'near',
      address: 'leader.running.low.near',
      now,
    })

    const openDraft = await createInvestmentForBucket({
      intentsAccountId: 'leader.open',
      bucketId: 'left-curve',
      now: new Date('2026-01-01T00:00:00.000Z'),
    })

    const runningHigh = await createInvestmentForBucket({
      intentsAccountId: 'leader.running.high',
      bucketId: 'left-curve',
      now: new Date('2026-01-03T00:00:00.000Z'),
    })

    const runningLow = await createInvestmentForBucket({
      intentsAccountId: 'leader.running.low',
      bucketId: 'left-curve',
      now: new Date('2026-01-01T00:00:00.000Z'),
    })

    const closedGain = await createInvestmentForBucket({
      intentsAccountId: 'leader.closed.gain',
      bucketId: 'left-curve',
      now: new Date('2026-01-02T00:00:00.000Z'),
    })

    const closedLoss = await createInvestmentForBucket({
      intentsAccountId: 'leader.closed.loss',
      bucketId: 'left-curve',
      now: new Date('2026-01-01T00:00:00.000Z'),
    })

    const runningHighOpenOrder = makeInvestOrder({
      id: '00000000-0000-0000-0000-000000000901',
      investmentId: runningHigh.id,
      intentsAccountId: 'leader.running.high',
      createdAt: new Date('2026-01-03T00:00:00.000Z'),
      openSettledAt: new Date('2026-01-03T00:00:00.000Z'),
      spendUsd: '200',
    })
    await upsertMockOrder(runningHighOpenOrder)
    await markRunningFromOrder({
      investmentId: runningHigh.id,
      order: runningHighOpenOrder,
      now: new Date('2026-01-03T00:00:00.000Z'),
    })

    const runningLowOpenOrder = makeInvestOrder({
      id: '00000000-0000-0000-0000-000000000902',
      investmentId: runningLow.id,
      intentsAccountId: 'leader.running.low',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      openSettledAt: new Date('2026-01-01T00:00:00.000Z'),
      spendUsd: '300',
    })
    await upsertMockOrder(runningLowOpenOrder)
    await markRunningFromOrder({
      investmentId: runningLow.id,
      order: runningLowOpenOrder,
      now: new Date('2026-01-01T00:00:00.000Z'),
    })

    const closedGainOpenOrder = makeInvestOrder({
      id: '00000000-0000-0000-0000-000000000903',
      investmentId: closedGain.id,
      intentsAccountId: 'leader.closed.gain',
      createdAt: new Date('2026-01-02T00:00:00.000Z'),
      openSettledAt: new Date('2026-01-02T00:00:00.000Z'),
      spendUsd: '50',
    })
    await upsertMockOrder(closedGainOpenOrder)
    await markRunningFromOrder({
      investmentId: closedGain.id,
      order: closedGainOpenOrder,
      now: new Date('2026-01-02T00:00:00.000Z'),
    })
    const closedGainExitOrder = makeExitOrder({
      id: '00000000-0000-0000-0000-000000000904',
      investmentId: closedGain.id,
      intentsAccountId: 'leader.closed.gain',
      createdAt: new Date('2026-01-04T00:00:00.000Z'),
      openSettledAt: new Date('2026-01-04T00:00:00.000Z'),
    })
    await upsertMockOrder(closedGainExitOrder)
    await markClosedFromOrder({
      investmentId: closedGain.id,
      order: closedGainExitOrder,
      now: new Date('2026-01-04T00:00:00.000Z'),
    })

    const closedLossOpenOrder = makeInvestOrder({
      id: '00000000-0000-0000-0000-000000000905',
      investmentId: closedLoss.id,
      intentsAccountId: 'leader.closed.loss',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      openSettledAt: new Date('2026-01-01T00:00:00.000Z'),
      spendUsd: '400',
    })
    await upsertMockOrder(closedLossOpenOrder)
    await markRunningFromOrder({
      investmentId: closedLoss.id,
      order: closedLossOpenOrder,
      now: new Date('2026-01-01T00:00:00.000Z'),
    })
    const closedLossExitOrder = makeExitOrder({
      id: '00000000-0000-0000-0000-000000000906',
      investmentId: closedLoss.id,
      intentsAccountId: 'leader.closed.loss',
      createdAt: new Date('2026-01-03T00:00:00.000Z'),
      openSettledAt: new Date('2026-01-03T00:00:00.000Z'),
    })
    await upsertMockOrder(closedLossExitOrder)
    await markClosedFromOrder({
      investmentId: closedLoss.id,
      order: closedLossExitOrder,
      now: new Date('2026-01-03T00:00:00.000Z'),
    })

    seeded = {
      openDraftId: openDraft.id,
      runningHighId: runningHigh.id,
      runningLowId: runningLow.id,
      closedGainId: closedGain.id,
      closedLossId: closedLoss.id,
    }
  })

  afterAll(async () => {
    const { destroyAppDbForTests } = await import('@/server/db/appDb')
    await destroyAppDbForTests()
    await dropDatabase(db)
  })

  it('returns RUNNING + CLOSED rows in ALL mode sorted by pnl%', async () => {
    const trpc = createTRPCRouter({ leaderboard: leaderboardRouter })
    const caller = trpc.createCaller(makeTestContext())

    const rows = await caller.leaderboard.list({
      mode: 'ALL',
      limit: 10,
    })

    expect(rows.map((row) => row.status)).toEqual([
      'CLOSED',
      'RUNNING',
      'RUNNING',
      'CLOSED',
    ])
    expect(rows.map((row) => row.investmentId)).toEqual([
      seeded.closedGainId,
      seeded.runningHighId,
      seeded.runningLowId,
      seeded.closedLossId,
    ])
  })

  it('returns CLOSED rows in REALISED mode sorted by pnl%', async () => {
    const trpc = createTRPCRouter({ leaderboard: leaderboardRouter })
    const caller = trpc.createCaller(makeTestContext())

    const rows = await caller.leaderboard.list({
      mode: 'REALISED',
      limit: 10,
    })

    expect(rows.map((row) => row.status)).toEqual(['CLOSED', 'CLOSED'])
    expect(rows.map((row) => row.investmentId)).toEqual([
      seeded.closedGainId,
      seeded.closedLossId,
    ])
  })

  it('returns rows sorted by deployed value in VALUE mode', async () => {
    const trpc = createTRPCRouter({ leaderboard: leaderboardRouter })
    const caller = trpc.createCaller(makeTestContext())

    const rows = await caller.leaderboard.list({
      mode: 'VALUE',
      limit: 10,
    })

    expect(rows.map((row) => row.investmentId)).toEqual([
      seeded.closedLossId,
      seeded.runningLowId,
      seeded.runningHighId,
      seeded.closedGainId,
    ])
    expect(rows.map((row) => row.status)).toEqual([
      'CLOSED',
      'RUNNING',
      'RUNNING',
      'CLOSED',
    ])
  })

  it('joins users + user_identities to expose wallet chain and address', async () => {
    const trpc = createTRPCRouter({ leaderboard: leaderboardRouter })
    const caller = trpc.createCaller(makeTestContext())

    const rows = await caller.leaderboard.list({
      mode: 'ALL',
      limit: 20,
    })

    const runningHigh = rows.find(
      (row) => row.investmentId === seeded.runningHighId,
    )
    expect(runningHigh?.actorChainType).toBe('evm')
    expect(runningHigh?.actorAddress).toBe(
      '0xabc0000000000000000000000000000000000123',
    )

    const runningLow = rows.find(
      (row) => row.investmentId === seeded.runningLowId,
    )
    expect(runningLow?.actorChainType).toBe('near')
    expect(runningLow?.actorAddress).toBe('leader.running.low.near')
  })
})
