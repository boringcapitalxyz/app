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

import type { Order } from '@/shared/domain/types'

const {
  ensureV2TokenRegistryFreshMock,
  getMarkPriceSnapshotByAssetIdMock,
  getV2TokenRegistryByIdsMock,
} = vi.hoisted(() => ({
  ensureV2TokenRegistryFreshMock: vi.fn(),
  getMarkPriceSnapshotByAssetIdMock: vi.fn(),
  getV2TokenRegistryByIdsMock: vi.fn(),
}))

vi.mock('@/server/services/priceSnapshot', () => ({
  getMarkPriceSnapshotByAssetId: getMarkPriceSnapshotByAssetIdMock,
}))

vi.mock('@/server/services/tokenRegistry', () => ({
  ensureV2TokenRegistryFresh: ensureV2TokenRegistryFreshMock,
  getV2TokenRegistryByIds: getV2TokenRegistryByIdsMock,
}))

const USDT = 'nep141:usdt.tether-token.near'
const BTC = 'nep141:btc.omft.near'
const ETH = 'nep141:eth.omft.near'

function makeOrder(args: {
  id: string
  investmentId: string
  intentsAccountId: string
  kind: 'INVEST' | 'EXIT' | 'REBALANCE'
  createdAt: Date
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
      fundingTokenId: USDT,
      kind: args.kind,
      spendAmount: '100',
      slippageBps: 50,
      legs: [
        {
          assetId: BTC,
          weightBps: 10_000,
          spendAmount: '100',
          spendAmountUsd: '100',
          estimatedOutAmount: '100000',
        },
      ],
      disclaimer: 'test',
    },
    swapLegs: [
      {
        destinationAssetId: BTC,
        depositAddress: 'deposit.near',
        depositType: 'INTENTS',
        fundingTokenId: USDT,
        amountIn: '100000000',
        amountInFormatted: '100',
        minAmountOut: '90000',
        amountOutFormatted: '0.001',
        status: 'SUCCESS',
      },
    ],
    openSettledAt: args.createdAt,
  }
}

describe('computeInvestmentAccounting', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({
      prefix: 'bucket_vitest_investment_accounting',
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
    ensureV2TokenRegistryFreshMock.mockReset()
    getV2TokenRegistryByIdsMock.mockReset()
    getMarkPriceSnapshotByAssetIdMock.mockReset()

    ensureV2TokenRegistryFreshMock.mockResolvedValue(undefined)
    getV2TokenRegistryByIdsMock.mockResolvedValue(
      new Map([
        [USDT, { symbol: 'USDT', decimals: 6 }],
        [BTC, { symbol: 'BTC', decimals: 8 }],
        [ETH, { symbol: 'ETH', decimals: 8 }],
      ]),
    )
    getMarkPriceSnapshotByAssetIdMock.mockResolvedValue({
      asOf: new Date('2026-01-10T12:34:56.000Z'),
      pricesByAssetId: {
        [BTC]: {
          assetId: BTC,
          priceUsd: 50_000,
          source: 'coingecko',
        },
        [USDT]: {
          assetId: USDT,
          priceUsd: 1,
          source: 'coingecko',
        },
        [ETH]: {
          assetId: ETH,
          priceUsd: 2_000,
          source: 'coingecko',
        },
      },
    })
  })

  afterAll(async () => {
    const { destroyAppDbForTests } = await import('@/server/db/appDb')
    await destroyAppDbForTests()
    await dropDatabase(db)
  }, 300_000)

  it('computes invested, mark value, pnl, and pct from ledger deltas', async () => {
    const intentsAccountId = 'investor.near'

    const { upsertUser } = await import('@/server/store/users')
    await upsertUser({ id: intentsAccountId })

    const { createInvestmentForBucket } =
      await import('@/server/store/investments')
    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
      now: new Date('2026-01-01T00:00:00.000Z'),
    })

    const openOrder = makeOrder({
      id: '00000000-0000-0000-0000-000000001001',
      investmentId: investment.id,
      intentsAccountId,
      kind: 'INVEST',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    })

    const { upsertMockOrder } = await import('@/server/store/orders')
    await upsertMockOrder(openOrder)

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
      .values({
        id: '00000000-0000-0000-0000-000000001011',
        user_id: intentsAccountId,
        occurred_at: '2026-01-01T00:00:01.000Z',
        source: 'order',
        source_ref: 'order:test:open',
        order_id: openOrder.id,
        intent_hash: 'intent_open',
        tx_hash: 'tx_open',
        block_height: null,
        block_timestamp: null,
        is_provisional: false,
        metadata: { test: true },
        created_at: '2026-01-01T00:00:01.000Z',
      })
      .execute()

    await appDb
      .insertInto('v2_ledger_entries')
      .values([
        {
          id: '00000000-0000-0000-0000-000000001021',
          ledger_transaction_id: '00000000-0000-0000-0000-000000001011',
          token_id: USDT,
          delta_base: '-100000000',
          delta_usd: null,
          created_at: '2026-01-01T00:00:01.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000001022',
          ledger_transaction_id: '00000000-0000-0000-0000-000000001011',
          token_id: BTC,
          delta_base: '100000',
          delta_usd: null,
          created_at: '2026-01-01T00:00:01.000Z',
        },
      ])
      .execute()

    const { computeInvestmentAccounting } =
      await import('./investmentAccounting')

    const snapshot = await computeInvestmentAccounting({
      investments: [
        {
          id: investment.id,
        },
      ],
    })

    const accounting = snapshot.byInvestmentId.get(investment.id)
    expect(accounting).toBeDefined()
    expect(accounting?.investedUsd).toBe(100)
    expect(accounting?.currentValueUsd).toBe(50)
    expect(accounting?.pnlUsd).toBe(-50)
    expect(accounting?.pnlPct).toBe(-50)
    expect(accounting?.holdingsByAssetId[BTC]).toBe('0.001')
    expect(snapshot.asOf.toISOString()).toBe('2026-01-10T12:34:56.000Z')
  })

  it('uses gross stablecoin flows for invested/proceeds instead of netting', async () => {
    const intentsAccountId = 'investor-gross.near'

    const { upsertUser } = await import('@/server/store/users')
    await upsertUser({ id: intentsAccountId })

    const { createInvestmentForBucket } =
      await import('@/server/store/investments')
    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
      now: new Date('2026-01-02T00:00:00.000Z'),
    })

    const openOrder = makeOrder({
      id: '00000000-0000-0000-0000-000000002001',
      investmentId: investment.id,
      intentsAccountId,
      kind: 'INVEST',
      createdAt: new Date('2026-01-02T00:00:00.000Z'),
    })
    const closeOrder = makeOrder({
      id: '00000000-0000-0000-0000-000000002002',
      investmentId: investment.id,
      intentsAccountId,
      kind: 'EXIT',
      createdAt: new Date('2026-01-03T00:00:00.000Z'),
    })

    const { upsertMockOrder } = await import('@/server/store/orders')
    await upsertMockOrder(openOrder)
    await upsertMockOrder(closeOrder)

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
          id: '00000000-0000-0000-0000-000000002011',
          user_id: intentsAccountId,
          occurred_at: '2026-01-02T00:00:01.000Z',
          source: 'order',
          source_ref: 'order:test:gross:open',
          order_id: openOrder.id,
          intent_hash: 'intent_gross_open',
          tx_hash: 'tx_gross_open',
          block_height: null,
          block_timestamp: null,
          is_provisional: false,
          metadata: { test: true },
          created_at: '2026-01-02T00:00:01.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000002012',
          user_id: intentsAccountId,
          occurred_at: '2026-01-03T00:00:01.000Z',
          source: 'order',
          source_ref: 'order:test:gross:close',
          order_id: closeOrder.id,
          intent_hash: 'intent_gross_close',
          tx_hash: 'tx_gross_close',
          block_height: null,
          block_timestamp: null,
          is_provisional: false,
          metadata: { test: true },
          created_at: '2026-01-03T00:00:01.000Z',
        },
      ])
      .execute()

    await appDb
      .insertInto('v2_ledger_entries')
      .values([
        {
          id: '00000000-0000-0000-0000-000000002021',
          ledger_transaction_id: '00000000-0000-0000-0000-000000002011',
          token_id: USDT,
          delta_base: '-100000000',
          delta_usd: null,
          created_at: '2026-01-02T00:00:01.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000002022',
          ledger_transaction_id: '00000000-0000-0000-0000-000000002011',
          token_id: BTC,
          delta_base: '100000',
          delta_usd: null,
          created_at: '2026-01-02T00:00:01.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000002023',
          ledger_transaction_id: '00000000-0000-0000-0000-000000002012',
          token_id: USDT,
          delta_base: '90000000',
          delta_usd: null,
          created_at: '2026-01-03T00:00:01.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000002024',
          ledger_transaction_id: '00000000-0000-0000-0000-000000002012',
          token_id: BTC,
          delta_base: '-100000',
          delta_usd: null,
          created_at: '2026-01-03T00:00:01.000Z',
        },
      ])
      .execute()

    const { computeInvestmentAccounting } =
      await import('./investmentAccounting')

    const snapshot = await computeInvestmentAccounting({
      investments: [
        {
          id: investment.id,
        },
      ],
    })

    const accounting = snapshot.byInvestmentId.get(investment.id)
    expect(accounting).toBeDefined()
    expect(accounting?.investedUsd).toBe(100)
    expect(accounting?.proceedsUsd).toBe(90)
  })

  it('includes successful rebalance deltas in holdings without changing invested cash flow', async () => {
    const intentsAccountId = 'investor-rebalance.near'

    const { upsertUser } = await import('@/server/store/users')
    await upsertUser({ id: intentsAccountId })

    const { createInvestmentForBucket } =
      await import('@/server/store/investments')
    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
      now: new Date('2026-01-04T00:00:00.000Z'),
    })

    const openOrder = makeOrder({
      id: '00000000-0000-0000-0000-000000003001',
      investmentId: investment.id,
      intentsAccountId,
      kind: 'INVEST',
      createdAt: new Date('2026-01-04T00:00:00.000Z'),
    })

    const rebalanceOrder: Order = {
      id: '00000000-0000-0000-0000-000000003002',
      investmentId: investment.id,
      bucketId: 'left-curve',
      createdAt: new Date('2026-01-05T00:00:00.000Z'),
      updatedAt: new Date('2026-01-05T00:00:00.000Z'),
      status: 'SUCCESS',
      intentsAccountId,
      quote: {
        bucketId: 'left-curve',
        fundingTokenId: BTC,
        kind: 'REBALANCE',
        spendAmount: '0.0004',
        slippageBps: 50,
        legs: [
          {
            assetId: ETH,
            originAssetId: BTC,
            weightBps: 5_000,
            spendAmount: '0.0004',
            spendAmountUsd: '20',
            estimatedOutAmount: '900000',
            estimatedOutAmountFormatted: '0.009',
            token: { symbol: 'ETH' },
            originToken: { symbol: 'BTC' },
          },
        ],
        disclaimer: 'test',
      },
      swapLegs: [
        {
          destinationAssetId: ETH,
          depositAddress: 'deposit.near',
          depositType: 'INTENTS',
          fundingTokenId: BTC,
          amountIn: '40000',
          amountInFormatted: '0.0004',
          minAmountOut: '850000',
          amountOutFormatted: '0.009',
          status: 'SUCCESS',
        },
      ],
      openSettledAt: new Date('2026-01-05T00:00:00.000Z'),
    }

    const { upsertMockOrder } = await import('@/server/store/orders')
    await upsertMockOrder(openOrder)
    await upsertMockOrder(rebalanceOrder)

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
          updated_at: '2026-01-04T00:00:00.000Z',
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
          updated_at: '2026-01-04T00:00:00.000Z',
        },
        {
          token_id: ETH,
          chain_type: 'near',
          contract_address: 'eth.omft.near',
          decimals: 8,
          symbol: 'ETH',
          name: 'ETH',
          icon_url: null,
          coingecko_id: 'ethereum',
          source: 'manual',
          updated_at: '2026-01-04T00:00:00.000Z',
        },
      ])
      .onConflict((oc) => oc.column('token_id').doNothing())
      .execute()

    await appDb
      .insertInto('v2_ledger_transactions')
      .values([
        {
          id: '00000000-0000-0000-0000-000000003011',
          user_id: intentsAccountId,
          occurred_at: '2026-01-04T00:00:01.000Z',
          source: 'order',
          source_ref: 'order:test:rebalance:open',
          order_id: openOrder.id,
          intent_hash: 'intent_open_rebalance',
          tx_hash: 'tx_open_rebalance',
          block_height: null,
          block_timestamp: null,
          is_provisional: false,
          metadata: { test: true },
          created_at: '2026-01-04T00:00:01.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000003012',
          user_id: intentsAccountId,
          occurred_at: '2026-01-05T00:00:01.000Z',
          source: 'order',
          source_ref: 'order:test:rebalance:rebalance',
          order_id: rebalanceOrder.id,
          intent_hash: 'intent_rebalance',
          tx_hash: 'tx_rebalance',
          block_height: null,
          block_timestamp: null,
          is_provisional: false,
          metadata: { test: true },
          created_at: '2026-01-05T00:00:01.000Z',
        },
      ])
      .execute()

    await appDb
      .insertInto('v2_ledger_entries')
      .values([
        {
          id: '00000000-0000-0000-0000-000000003021',
          ledger_transaction_id: '00000000-0000-0000-0000-000000003011',
          token_id: USDT,
          delta_base: '-100000000',
          delta_usd: null,
          created_at: '2026-01-04T00:00:01.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000003022',
          ledger_transaction_id: '00000000-0000-0000-0000-000000003011',
          token_id: BTC,
          delta_base: '100000',
          delta_usd: null,
          created_at: '2026-01-04T00:00:01.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000003023',
          ledger_transaction_id: '00000000-0000-0000-0000-000000003012',
          token_id: BTC,
          delta_base: '-40000',
          delta_usd: null,
          created_at: '2026-01-05T00:00:01.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000003024',
          ledger_transaction_id: '00000000-0000-0000-0000-000000003012',
          token_id: ETH,
          delta_base: '900000',
          delta_usd: null,
          created_at: '2026-01-05T00:00:01.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000003025',
          ledger_transaction_id: '00000000-0000-0000-0000-000000003012',
          token_id: USDT,
          delta_base: '1000000',
          delta_usd: null,
          created_at: '2026-01-05T00:00:01.000Z',
        },
      ])
      .execute()

    const { computeInvestmentAccounting } =
      await import('./investmentAccounting')

    const snapshot = await computeInvestmentAccounting({
      investments: [{ id: investment.id }],
    })

    const accounting = snapshot.byInvestmentId.get(investment.id)
    expect(accounting).toBeDefined()
    expect(accounting?.investedUsd).toBe(100)
    expect(accounting?.proceedsUsd).toBe(0)
    expect(accounting?.currentValueUsd).toBe(49)
    expect(accounting?.pnlUsd).toBe(-51)
    expect(accounting?.pnlPct).toBe(-51)
    expect(accounting?.holdingsByAssetId).toEqual({
      [BTC]: '0.0006',
      [ETH]: '0.009',
      [USDT]: '1',
    })
  })
})
