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

const USDT = 'nep141:usdt.tether-token.near'
const BTC = 'nep141:btc.omft.near'

const {
  ensureV2TokenRegistryFreshMock,
  getMarkPriceSnapshotByAssetIdMock,
  getV2TokenRegistryByIdsMock,
  getBucketSeriesMock,
} = vi.hoisted(() => ({
  ensureV2TokenRegistryFreshMock: vi.fn(),
  getMarkPriceSnapshotByAssetIdMock: vi.fn(),
  getV2TokenRegistryByIdsMock: vi.fn(),
  getBucketSeriesMock: vi.fn(),
}))

vi.mock('@/server/services/marketData', () => ({
  getBucketSeries: getBucketSeriesMock,
}))

vi.mock('@/server/services/priceSnapshot', () => ({
  getMarkPriceSnapshotByAssetId: getMarkPriceSnapshotByAssetIdMock,
}))

vi.mock('@/server/services/tokenRegistry', () => ({
  ensureV2TokenRegistryFresh: ensureV2TokenRegistryFreshMock,
  getV2TokenRegistryByIds: getV2TokenRegistryByIdsMock,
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
      fundingTokenId: USDT,
      kind: 'INVEST',
      spendAmount: args.spendUsd,
      slippageBps: 50,
      legs: [
        {
          assetId: BTC,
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
        destinationAssetId: BTC,
        depositAddress: 'deposit.near',
        depositType: 'INTENTS',
        fundingTokenId: USDT,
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
      fundingTokenId: USDT,
      kind: 'EXIT',
      spendAmount: 'ALL',
      slippageBps: 50,
      legs: [
        {
          assetId: BTC,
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
        destinationAssetId: USDT,
        depositAddress: 'deposit.near',
        depositType: 'INTENTS',
        fundingTokenId: BTC,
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
    closedDraftId: string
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

    ensureV2TokenRegistryFreshMock.mockResolvedValue(undefined)
    getV2TokenRegistryByIdsMock.mockResolvedValue(
      new Map([
        [USDT, { symbol: 'USDT', decimals: 6 }],
        [BTC, { symbol: 'BTC', decimals: 8 }],
      ]),
    )
    getMarkPriceSnapshotByAssetIdMock.mockResolvedValue({
      asOf: new Date('2026-01-05T00:00:00.000Z'),
      pricesByAssetId: {
        [USDT]: {
          assetId: USDT,
          priceUsd: 1,
          source: 'db',
        },
        [BTC]: {
          assetId: BTC,
          priceUsd: 60_000,
          source: 'db',
        },
      },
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
      closeOpenInvestmentForOwner,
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
    const closedDraft = await createInvestmentForBucket({
      intentsAccountId: 'leader.open',
      bucketId: 'left-curve',
      now: new Date('2026-01-02T00:00:00.000Z'),
    })
    await closeOpenInvestmentForOwner({
      investmentId: closedDraft.id,
      intentsAccountId: 'leader.open',
      now: new Date('2026-01-03T00:00:00.000Z'),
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

    const { getAppDb } = await import('@/server/db/appDb')
    const appDb = getAppDb()

    await appDb
      .insertInto('v2_tokens')
      .values([
        {
          token_id: USDT,
          chain_type: 'near',
          contract_address: 'usdt.tether-token.near',
          decimals: 6,
          symbol: 'USDT',
          name: 'USDT',
          icon_url: null,
          coingecko_id: 'tether',
          source: 'manual',
          updated_at: '2026-01-01T00:00:00.000Z',
        },
        {
          token_id: BTC,
          chain_type: 'near',
          contract_address: 'btc.omft.near',
          decimals: 8,
          symbol: 'BTC',
          name: 'BTC',
          icon_url: null,
          coingecko_id: 'bitcoin',
          source: 'manual',
          updated_at: '2026-01-01T00:00:00.000Z',
        },
      ])
      .onConflict((oc) => oc.column('token_id').doNothing())
      .execute()

    await appDb
      .insertInto('v2_ledger_transactions')
      .values([
        {
          id: '00000000-0000-0000-0000-000000009101',
          user_id: 'leader.running.high',
          occurred_at: '2026-01-03T00:00:00.000Z',
          source: 'order',
          source_ref: 'leaderboard:running-high:open',
          order_id: runningHighOpenOrder.id,
          intent_hash: 'intent_running_high_open',
          tx_hash: 'tx_running_high_open',
          block_height: null,
          block_timestamp: null,
          is_provisional: false,
          metadata: { test: true },
          created_at: '2026-01-03T00:00:00.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000009102',
          user_id: 'leader.running.low',
          occurred_at: '2026-01-01T00:00:00.000Z',
          source: 'order',
          source_ref: 'leaderboard:running-low:open',
          order_id: runningLowOpenOrder.id,
          intent_hash: 'intent_running_low_open',
          tx_hash: 'tx_running_low_open',
          block_height: null,
          block_timestamp: null,
          is_provisional: false,
          metadata: { test: true },
          created_at: '2026-01-01T00:00:00.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000009103',
          user_id: 'leader.closed.gain',
          occurred_at: '2026-01-02T00:00:00.000Z',
          source: 'order',
          source_ref: 'leaderboard:closed-gain:open',
          order_id: closedGainOpenOrder.id,
          intent_hash: 'intent_closed_gain_open',
          tx_hash: 'tx_closed_gain_open',
          block_height: null,
          block_timestamp: null,
          is_provisional: false,
          metadata: { test: true },
          created_at: '2026-01-02T00:00:00.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000009104',
          user_id: 'leader.closed.gain',
          occurred_at: '2026-01-04T00:00:00.000Z',
          source: 'order',
          source_ref: 'leaderboard:closed-gain:close',
          order_id: closedGainExitOrder.id,
          intent_hash: 'intent_closed_gain_close',
          tx_hash: 'tx_closed_gain_close',
          block_height: null,
          block_timestamp: null,
          is_provisional: false,
          metadata: { test: true },
          created_at: '2026-01-04T00:00:00.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000009105',
          user_id: 'leader.closed.loss',
          occurred_at: '2026-01-01T00:00:00.000Z',
          source: 'order',
          source_ref: 'leaderboard:closed-loss:open',
          order_id: closedLossOpenOrder.id,
          intent_hash: 'intent_closed_loss_open',
          tx_hash: 'tx_closed_loss_open',
          block_height: null,
          block_timestamp: null,
          is_provisional: false,
          metadata: { test: true },
          created_at: '2026-01-01T00:00:00.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000009106',
          user_id: 'leader.closed.loss',
          occurred_at: '2026-01-03T00:00:00.000Z',
          source: 'order',
          source_ref: 'leaderboard:closed-loss:close',
          order_id: closedLossExitOrder.id,
          intent_hash: 'intent_closed_loss_close',
          tx_hash: 'tx_closed_loss_close',
          block_height: null,
          block_timestamp: null,
          is_provisional: false,
          metadata: { test: true },
          created_at: '2026-01-03T00:00:00.000Z',
        },
      ])
      .execute()

    await appDb
      .insertInto('v2_ledger_entries')
      .values([
        {
          id: '00000000-0000-0000-0000-000000009201',
          ledger_transaction_id: '00000000-0000-0000-0000-000000009101',
          token_id: USDT,
          delta_base: '-200000000',
          delta_usd: null,
          created_at: '2026-01-03T00:00:00.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000009202',
          ledger_transaction_id: '00000000-0000-0000-0000-000000009101',
          token_id: BTC,
          delta_base: '400000',
          delta_usd: null,
          created_at: '2026-01-03T00:00:00.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000009203',
          ledger_transaction_id: '00000000-0000-0000-0000-000000009102',
          token_id: USDT,
          delta_base: '-300000000',
          delta_usd: null,
          created_at: '2026-01-01T00:00:00.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000009204',
          ledger_transaction_id: '00000000-0000-0000-0000-000000009102',
          token_id: BTC,
          delta_base: '450000',
          delta_usd: null,
          created_at: '2026-01-01T00:00:00.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000009205',
          ledger_transaction_id: '00000000-0000-0000-0000-000000009103',
          token_id: USDT,
          delta_base: '-50000000',
          delta_usd: null,
          created_at: '2026-01-02T00:00:00.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000009206',
          ledger_transaction_id: '00000000-0000-0000-0000-000000009103',
          token_id: BTC,
          delta_base: '100000',
          delta_usd: null,
          created_at: '2026-01-02T00:00:00.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000009207',
          ledger_transaction_id: '00000000-0000-0000-0000-000000009104',
          token_id: USDT,
          delta_base: '90000000',
          delta_usd: null,
          created_at: '2026-01-04T00:00:00.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000009208',
          ledger_transaction_id: '00000000-0000-0000-0000-000000009104',
          token_id: BTC,
          delta_base: '-100000',
          delta_usd: null,
          created_at: '2026-01-04T00:00:00.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000009209',
          ledger_transaction_id: '00000000-0000-0000-0000-000000009105',
          token_id: USDT,
          delta_base: '-400000000',
          delta_usd: null,
          created_at: '2026-01-01T00:00:00.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000009210',
          ledger_transaction_id: '00000000-0000-0000-0000-000000009105',
          token_id: BTC,
          delta_base: '800000',
          delta_usd: null,
          created_at: '2026-01-01T00:00:00.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000009211',
          ledger_transaction_id: '00000000-0000-0000-0000-000000009106',
          token_id: USDT,
          delta_base: '250000000',
          delta_usd: null,
          created_at: '2026-01-03T00:00:00.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000009212',
          ledger_transaction_id: '00000000-0000-0000-0000-000000009106',
          token_id: BTC,
          delta_base: '-800000',
          delta_usd: null,
          created_at: '2026-01-03T00:00:00.000Z',
        },
      ])
      .execute()

    seeded = {
      openDraftId: openDraft.id,
      closedDraftId: closedDraft.id,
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
  }, 300_000)

  it('returns RUNNING + CLOSED + OPEN rows in ALL mode sorted by pnl%', async () => {
    const trpc = createTRPCRouter({ leaderboard: leaderboardRouter })
    const caller = trpc.createCaller(makeTestContext())

    const rows = await caller.leaderboard.list({
      mode: 'ALL',
      limit: 10,
    })

    expect(rows).toHaveLength(6)
    expect(rows[0]?.investmentId).toBe(seeded.closedGainId)
    expect(rows.at(-1)?.investmentId).toBe(seeded.closedLossId)
    expect(rows.map((row) => row.investmentId)).toEqual(
      expect.arrayContaining([
        seeded.runningHighId,
        seeded.runningLowId,
        seeded.openDraftId,
        seeded.closedDraftId,
      ]),
    )
    expect(
      rows.findIndex((row) => row.investmentId === seeded.runningHighId),
    ).toBeLessThan(
      rows.findIndex((row) => row.investmentId === seeded.runningLowId),
    )
    const openDraft = rows.find(
      (row) => row.investmentId === seeded.openDraftId,
    )
    expect(openDraft).toMatchObject({
      status: 'OPEN',
      investedUsd: 'N/A',
      valueUsd: 'N/A',
      pnlUsd: 'N/A',
      pnlPct: '20.00',
    })
    const closedDraft = rows.find(
      (row) => row.investmentId === seeded.closedDraftId,
    )
    expect(closedDraft).toMatchObject({
      status: 'CLOSED',
      investedUsd: 'N/A',
      valueUsd: 'N/A',
      pnlUsd: 'N/A',
      pnlPct: '-18.18',
    })
  }, 300_000)

  it('returns OPEN + CLOSED draft rows in PAPER mode sorted by pnl%', async () => {
    const trpc = createTRPCRouter({ leaderboard: leaderboardRouter })
    const caller = trpc.createCaller(makeTestContext())

    const rows = await caller.leaderboard.list({
      mode: 'PAPER',
      limit: 10,
    })

    expect(rows.map((row) => row.investmentId)).toEqual([
      seeded.openDraftId,
      seeded.closedDraftId,
    ])
    expect(rows.map((row) => row.status)).toEqual(['OPEN', 'CLOSED'])
    expect(rows.some((row) => row.investmentId === seeded.runningHighId)).toBe(
      false,
    )
    expect(rows.some((row) => row.investmentId === seeded.runningLowId)).toBe(
      false,
    )
    expect(rows.some((row) => row.investmentId === seeded.closedGainId)).toBe(
      false,
    )
    expect(rows.some((row) => row.investmentId === seeded.closedLossId)).toBe(
      false,
    )

    const openDraft = rows.find(
      (row) => row.investmentId === seeded.openDraftId,
    )
    expect(openDraft).toMatchObject({
      investedUsd: 'N/A',
      valueUsd: 'N/A',
      pnlUsd: 'N/A',
      pnlPct: '20.00',
    })

    const closedDraft = rows.find(
      (row) => row.investmentId === seeded.closedDraftId,
    )
    expect(closedDraft).toMatchObject({
      investedUsd: 'N/A',
      valueUsd: 'N/A',
      pnlUsd: 'N/A',
      pnlPct: '-18.18',
    })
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
    expect(rows.some((row) => row.investmentId === seeded.openDraftId)).toBe(
      false,
    )
    expect(rows.some((row) => row.investmentId === seeded.closedDraftId)).toBe(
      false,
    )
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
    expect(rows.some((row) => row.investmentId === seeded.openDraftId)).toBe(
      false,
    )
    expect(rows.some((row) => row.investmentId === seeded.closedDraftId)).toBe(
      false,
    )
  })

  it('aggregates non-draft investment accounting by wallet in listWallets', async () => {
    const trpc = createTRPCRouter({ leaderboard: leaderboardRouter })
    const caller = trpc.createCaller(makeTestContext())

    const rows = await caller.leaderboard.listWallets({
      limit: 10,
    })

    expect(rows.map((row) => row.intentsAccountId)).toEqual([
      'leader.closed.loss',
      'leader.running.low',
      'leader.running.high',
      'leader.closed.gain',
    ])
    expect(rows.map((row) => row.investedUsd)).toEqual([
      '400.00',
      '300.00',
      '200.00',
      '50.00',
    ])
    expect(rows.map((row) => row.investmentCount)).toEqual([1, 1, 1, 1])
    expect(rows.map((row) => row.runningCount)).toEqual([0, 1, 1, 0])
    expect(rows.map((row) => row.closedCount)).toEqual([1, 0, 0, 1])

    const runningHigh = rows.find(
      (row) => row.intentsAccountId === 'leader.running.high',
    )
    expect(runningHigh).toMatchObject({
      actorChainType: 'evm',
      actorAddress: '0xabc0000000000000000000000000000000000123',
      valueUsd: '240.00',
      pnlUsd: '40.00',
      pnlPct: '20.00',
    })
    expect(runningHigh?.latestActivityAt.toISOString()).toBe(
      '2026-01-03T00:00:00.000Z',
    )

    const closedGain = rows.find(
      (row) => row.intentsAccountId === 'leader.closed.gain',
    )
    expect(closedGain).toMatchObject({
      valueUsd: '90.00',
      pnlUsd: '40.00',
      pnlPct: '80.00',
    })
    expect(closedGain?.latestActivityAt.toISOString()).toBe(
      '2026-01-04T00:00:00.000Z',
    )

    expect(rows.some((row) => row.intentsAccountId === 'leader.open')).toBe(
      false,
    )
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
