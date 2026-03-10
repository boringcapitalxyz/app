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

import type { Order } from '@/shared/domain/types'

const {
  ensureV2TokenRegistryFreshMock,
  getMarkPriceSnapshotByAssetIdMock,
  getTokenDisplayByAssetIdsMock,
  getV2TokenRegistryByIdsMock,
} = vi.hoisted(() => ({
  ensureV2TokenRegistryFreshMock: vi.fn(),
  getMarkPriceSnapshotByAssetIdMock: vi.fn(),
  getTokenDisplayByAssetIdsMock: vi.fn(),
  getV2TokenRegistryByIdsMock: vi.fn(),
}))

vi.mock('@/server/services/priceSnapshot', () => ({
  getMarkPriceSnapshotByAssetId: getMarkPriceSnapshotByAssetIdMock,
}))

vi.mock('@/server/services/tokenDisplay', () => ({
  getTokenDisplayByAssetIds: getTokenDisplayByAssetIdsMock,
}))

vi.mock('@/server/services/tokenRegistry', () => ({
  ensureV2TokenRegistryFresh: ensureV2TokenRegistryFreshMock,
  getV2TokenRegistryByIds: getV2TokenRegistryByIdsMock,
}))

const USDT = 'nep141:usdt.tether-token.near'
const BTC = 'nep141:btc.omft.near'
const ETH = 'nep141:eth.omft.near'
const LEGACY_BTC = '1cs_v1:near:nep141:btc.omft.near'

function buildInvestOrder(args: {
  id: string
  investmentId: string
  intentsAccountId: string
  now: Date
}): Order {
  return {
    id: args.id,
    investmentId: args.investmentId,
    bucketId: 'left-curve',
    createdAt: args.now,
    updatedAt: args.now,
    status: 'SUCCESS',
    intentsAccountId: args.intentsAccountId,
    quote: {
      bucketId: 'left-curve',
      fundingTokenId: USDT,
      kind: 'INVEST',
      spendAmount: '100',
      slippageBps: 50,
      legs: [
        {
          assetId: LEGACY_BTC,
          weightBps: 10_000,
          spendAmount: '100',
          spendAmountUsd: '100',
          estimatedOutAmount: '100000',
          estimatedOutAmountFormatted: '0.001',
          token: { symbol: 'BTC' },
        },
      ],
      disclaimer: 'test',
    },
    swapLegs: [
      {
        destinationAssetId: LEGACY_BTC,
        depositAddress: 'deposit.intents.near',
        depositType: 'INTENTS',
        fundingTokenId: USDT,
        amountIn: '100000000',
        amountInFormatted: '100',
        minAmountOut: '100000',
        amountOutFormatted: '0.001',
        executedOutAmount: '100000',
        executedOutAmountFormatted: '0.001',
        status: 'SUCCESS',
        updatedAt: args.now,
        correlationId: 'invest-cid',
        signature: 'invest-sig',
        swapDetails: {
          amountIn: '100000000',
          amountInFormatted: '100',
          amountOut: '100000',
          amountOutFormatted: '0.001',
          intentHashes: ['invest-intent'],
          nearTxHashes: ['invest-tx'],
        },
      },
    ],
    openSettledAt: args.now,
    openIntentHash: 'invest-intent',
    openTxHash: 'invest-tx',
  }
}

function buildRebalanceOrder(args: {
  id: string
  investmentId: string
  intentsAccountId: string
  now: Date
}): Order {
  return {
    id: args.id,
    investmentId: args.investmentId,
    bucketId: 'left-curve',
    createdAt: args.now,
    updatedAt: args.now,
    status: 'SUCCESS',
    intentsAccountId: args.intentsAccountId,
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
          spendAmount: '0.0003',
          spendAmountUsd: '15',
          estimatedOutAmount: '300000000000000000',
          estimatedOutAmountFormatted: '0.3',
          estimatedOutAmountUsd: '600',
          token: { symbol: 'ETH' },
          originToken: { symbol: 'BTC' },
        },
        {
          assetId: USDT,
          originAssetId: BTC,
          weightBps: 0,
          spendAmount: '0.0001',
          spendAmountUsd: '5',
          estimatedOutAmount: '20000000',
          estimatedOutAmountFormatted: '20',
          estimatedOutAmountUsd: '20',
          token: { symbol: 'USDT' },
          originToken: { symbol: 'BTC' },
        },
      ],
      disclaimer: 'test',
    },
    swapLegs: [
      {
        destinationAssetId: ETH,
        depositAddress: 'rebalance-eth.intents.near',
        depositType: 'INTENTS',
        fundingTokenId: BTC,
        amountIn: '30000',
        amountInFormatted: '0.0003',
        minAmountOut: '250000000000000000',
        quotedOutAmountFormatted: '0.3',
        executedOutAmount: '300000000000000000',
        executedOutAmountFormatted: '0.3',
        status: 'SUCCESS',
        updatedAt: args.now,
        correlationId: 'rebalance-eth-cid',
        signature: 'rebalance-eth-sig',
        swapDetails: {
          amountIn: '30000',
          amountInFormatted: '0.0003',
          amountOut: '300000000000000000',
          amountOutFormatted: '0.3',
          intentHashes: ['rebalance-eth-intent'],
          nearTxHashes: ['rebalance-eth-tx'],
        },
      },
      {
        destinationAssetId: USDT,
        depositAddress: 'rebalance-usdt.intents.near',
        depositType: 'INTENTS',
        fundingTokenId: BTC,
        amountIn: '10000',
        amountInFormatted: '0.0001',
        minAmountOut: '19000000',
        quotedOutAmountFormatted: '20',
        executedOutAmount: '20000000',
        executedOutAmountFormatted: '20',
        status: 'SUCCESS',
        updatedAt: args.now,
        correlationId: 'rebalance-usdt-cid',
        signature: 'rebalance-usdt-sig',
        swapDetails: {
          amountIn: '10000',
          amountInFormatted: '0.0001',
          amountOut: '20000000',
          amountOutFormatted: '20',
          intentHashes: ['rebalance-usdt-intent'],
          nearTxHashes: ['rebalance-usdt-tx'],
        },
      },
    ],
    openSettledAt: args.now,
    openIntentHash: 'rebalance-intent',
    openTxHash: 'rebalance-tx',
  }
}

describe('getInvestmentHoldings (db)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({
      prefix: 'bucket_vitest_investment_holdings',
    })
    process.env.APP_DATABASE_URL = db.databaseUrl
    process.env.ONECLICK_BASE_URL = 'https://example.com'

    const { resetServerEnvForTests } = await import('@/server/env')
    resetServerEnvForTests()

    await runMigrations({
      databaseUrl: db.databaseUrl,
      migrationTableSchema: db.kind === 'schema' ? db.dbName : undefined,
    })
  }, 120_000)

  beforeEach(() => {
    ensureV2TokenRegistryFreshMock.mockReset()
    getMarkPriceSnapshotByAssetIdMock.mockReset()
    getTokenDisplayByAssetIdsMock.mockReset()
    getV2TokenRegistryByIdsMock.mockReset()

    ensureV2TokenRegistryFreshMock.mockResolvedValue(undefined)
    getV2TokenRegistryByIdsMock.mockImplementation(
      (assetIds: Array<string>) =>
        new Map(
          assetIds.flatMap((assetId) => {
            if (assetId === BTC) return [[BTC, { symbol: 'BTC', decimals: 8 }]]
            if (assetId === ETH) return [[ETH, { symbol: 'ETH', decimals: 18 }]]
            if (assetId === USDT)
              return [[USDT, { symbol: 'USDT', decimals: 6 }]]
            return []
          }),
        ),
    )
    getTokenDisplayByAssetIdsMock.mockImplementation(
      (assetIds: Array<string>) =>
        new Map(
          assetIds.flatMap((assetId) => {
            if (assetId === BTC)
              return [
                [BTC, { symbol: 'BTC', icon: 'https://example.com/btc.png' }],
              ]
            if (assetId === ETH)
              return [
                [ETH, { symbol: 'ETH', icon: 'https://example.com/eth.png' }],
              ]
            if (assetId === USDT)
              return [
                [
                  USDT,
                  { symbol: 'USDT', icon: 'https://example.com/usdt.png' },
                ],
              ]
            return []
          }),
        ),
    )
    getMarkPriceSnapshotByAssetIdMock.mockResolvedValue({
      asOf: new Date('2026-02-15T12:00:00.000Z'),
      pricesByAssetId: {
        [BTC]: { assetId: BTC, priceUsd: 50_000, source: 'coingecko' },
        [ETH]: { assetId: ETH, priceUsd: 2_000, source: 'coingecko' },
        [USDT]: { assetId: USDT, priceUsd: 1, source: 'coingecko' },
      },
    })
  })

  afterAll(async () => {
    const { destroyAppDbForTests } = await import('@/server/db/appDb')
    await destroyAppDbForTests()
    await dropDatabase(db)
  }, 120_000)

  it('tracks rebalance deltas from ledger truth and keeps positive stable balances', async () => {
    const now = new Date('2026-02-15T00:00:00.000Z')
    const intentsAccountId = 'rebalance-holdings-user.near'

    const { getAppDb } = await import('@/server/db/appDb')
    const { syncOrderLedgerFromOrder } =
      await import('@/server/services/orderLedger')
    const { createInvestmentForBucket, markRunningFromOrder } =
      await import('@/server/store/investments')
    const { upsertMockOrder } = await import('@/server/store/orders')
    const { upsertUser } = await import('@/server/store/users')
    const { getInvestmentHoldings } = await import('./investmentHoldings')

    await upsertUser({ id: intentsAccountId, now })
    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
      now,
    })
    const appDb = getAppDb()

    await appDb
      .insertInto('v2_tokens')
      .values([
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
          updated_at: now.toISOString(),
        },
        {
          token_id: ETH,
          chain_type: 'near',
          contract_address: 'eth.omft.near',
          decimals: 18,
          symbol: 'ETH',
          name: 'ETH',
          icon_url: null,
          coingecko_id: 'ethereum',
          source: 'manual',
          updated_at: now.toISOString(),
        },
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
          updated_at: now.toISOString(),
        },
      ])
      .onConflict((oc) => oc.column('token_id').doNothing())
      .execute()

    const openOrder = buildInvestOrder({
      id: '00000000-0000-0000-0000-000000001101',
      investmentId: investment.id,
      intentsAccountId,
      now,
    })
    const rebalanceOrder = buildRebalanceOrder({
      id: '00000000-0000-0000-0000-000000001102',
      investmentId: investment.id,
      intentsAccountId,
      now: new Date('2026-02-15T00:05:00.000Z'),
    })

    await upsertMockOrder(openOrder)
    await upsertMockOrder(rebalanceOrder)
    await markRunningFromOrder({
      investmentId: investment.id,
      order: openOrder,
      now,
    })
    await syncOrderLedgerFromOrder({ order: openOrder })
    await syncOrderLedgerFromOrder({ order: rebalanceOrder })

    const snapshot = await getInvestmentHoldings({
      investmentId: investment.id,
    })
    const btcHolding = snapshot.holdingsByAssetId.get(BTC)
    const ethHolding = snapshot.holdingsByAssetId.get(ETH)
    const usdtHolding = snapshot.holdingsByAssetId.get(USDT)

    expect(snapshot.asOf.toISOString()).toBe('2026-02-15T12:00:00.000Z')
    expect(snapshot.holdingsByAssetId.has(LEGACY_BTC)).toBe(false)
    expect(btcHolding).toMatchObject({
      assetId: BTC,
      symbol: 'BTC',
      amountBase: 60000n,
      amountFormatted: '0.0006',
      markPriceUsd: 50_000,
    })
    expect(btcHolding?.valueUsd).toBeCloseTo(30, 10)
    expect(ethHolding).toMatchObject({
      assetId: ETH,
      symbol: 'ETH',
      amountBase: 300000000000000000n,
      amountFormatted: '0.3',
      markPriceUsd: 2_000,
      valueUsd: 600,
    })
    expect(usdtHolding).toMatchObject({
      assetId: USDT,
      symbol: 'USDT',
      amountBase: 20000000n,
      amountFormatted: '20',
      markPriceUsd: 1,
      valueUsd: 20,
    })
    expect(snapshot.totalValueUsd).toBeCloseTo(650, 10)
  })
})
