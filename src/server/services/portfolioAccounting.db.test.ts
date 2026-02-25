import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../scripts/db/testDb'
import { runMigrations } from '../../../scripts/db/runMigrations'

const { oneClickTokensMock, getMarkPriceSnapshotByAssetIdMock } = vi.hoisted(
  () => ({
    oneClickTokensMock: vi.fn(),
    getMarkPriceSnapshotByAssetIdMock: vi.fn(),
  }),
)

vi.mock('@/server/services/oneclickTokens', () => ({
  getOneClickTokenList: oneClickTokensMock,
}))

vi.mock('@/server/services/priceSnapshot', () => ({
  getMarkPriceSnapshotByAssetId: getMarkPriceSnapshotByAssetIdMock,
}))

describe('portfolioAccounting (db)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({ prefix: 'bucket_vitest_portfolio' })
    process.env.APP_DATABASE_URL = db.databaseUrl

    const { resetServerEnvForTests } = await import('@/server/env')
    resetServerEnvForTests()

    await runMigrations({
      databaseUrl: db.databaseUrl,
      migrationTableSchema: db.kind === 'schema' ? db.dbName : undefined,
    })

    oneClickTokensMock.mockResolvedValue([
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
        price: 50_000,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
    ])

    getMarkPriceSnapshotByAssetIdMock.mockResolvedValue({
      asOf: new Date('2026-01-01T00:00:00.000Z'),
      pricesByAssetId: {
        'nep141:usdt.tether-token.near': {
          assetId: 'nep141:usdt.tether-token.near',
          priceUsd: 1,
          source: 'db',
        },
        'nep141:btc.omft.near': {
          assetId: 'nep141:btc.omft.near',
          priceUsd: 50_000,
          source: 'db',
        },
      },
    })
  })

  afterAll(async () => {
    const { destroyAppDbForTests } = await import('@/server/db/appDb')
    await destroyAppDbForTests()
    await dropDatabase(db)
  })

  it('computes holdings + avg cost basis from token diff legs', async () => {
    const intentsAccountId = 'user.near'
    const { upsertUser } = await import('@/server/store/users')
    await upsertUser({ id: intentsAccountId })

    const { getAppDb } = await import('@/server/db/appDb')
    const appDb = getAppDb()

    await appDb
      .insertInto('v2_tokens')
      .values([
        {
          token_id: 'nep141:usdt.tether-token.near',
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
          token_id: 'nep141:btc.omft.near',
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
      .execute()

    await appDb
      .insertInto('v2_token_price_points')
      .values([
        {
          token_id: 'nep141:usdt.tether-token.near',
          interval: '1h',
          t: '2026-01-01T00:00:00.000Z',
          price_usd: '1.0',
          source: 'manual',
          fetched_at: '2026-01-01T00:00:00.000Z',
        },
        {
          token_id: 'nep141:btc.omft.near',
          interval: '1h',
          t: '2026-01-01T00:00:00.000Z',
          price_usd: '50000.0',
          source: 'manual',
          fetched_at: '2026-01-01T00:00:00.000Z',
        },
      ])
      .execute()

    await appDb
      .insertInto('v2_ledger_transactions')
      .values({
        id: '00000000-0000-0000-0000-000000000401',
        user_id: intentsAccountId,
        occurred_at: '2026-01-01T00:00:00.000Z',
        source: 'order',
        source_ref: 'order:test:leg:0',
        order_id: null,
        intent_hash: 'intent_1',
        tx_hash: 'tx1',
        block_height: null,
        block_timestamp: null,
        is_provisional: false,
        metadata: { test: true },
        created_at: '2026-01-01T00:00:00.000Z',
      })
      .execute()

    // Buy 0.001 BTC for 100 USDT.
    await appDb
      .insertInto('v2_ledger_entries')
      .values([
        {
          id: '00000000-0000-0000-0000-000000000411',
          ledger_transaction_id: '00000000-0000-0000-0000-000000000401',
          token_id: 'nep141:usdt.tether-token.near',
          delta_base: '-100000000',
          delta_usd: null,
          created_at: '2026-01-01T00:00:00.000Z',
        },
        {
          id: '00000000-0000-0000-0000-000000000412',
          ledger_transaction_id: '00000000-0000-0000-0000-000000000401',
          token_id: 'nep141:btc.omft.near',
          delta_base: '100000', // 0.001 BTC (8 decimals)
          delta_usd: null,
          created_at: '2026-01-01T00:00:00.000Z',
        },
      ])
      .execute()

    const { computePortfolioSnapshot } =
      await import('@/server/services/portfolioAccounting')

    const snapshot = await computePortfolioSnapshot({ intentsAccountId })

    const btc = snapshot.holdings.find(
      (h) => h.assetId === 'nep141:btc.omft.near',
    )
    expect(btc).toMatchObject({
      symbol: 'BTC',
      amount: '0.001',
      avgCostUsd: '100000.00',
    })

    expect(snapshot.pnl).toMatchObject({
      costBasisUsd: '100.00',
      valueUsd: '50.00',
      pnlUsd: '-50.00',
    })
  })
})
