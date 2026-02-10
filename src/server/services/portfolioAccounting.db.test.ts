import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../scripts/db/testDb'
import { runMigrations } from '../../../scripts/db/runMigrations'

const { oneClickTokensMock } = vi.hoisted(() => ({
  oneClickTokensMock: vi.fn(),
}))

vi.mock('@/server/services/oneclickTokens', () => ({
  getOneClickTokenList: oneClickTokensMock,
}))

describe('portfolioAccounting (db)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    process.env.PORTFOLIO_SYNC_DISABLED = '1'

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
  })

  afterAll(async () => {
    delete process.env.PORTFOLIO_SYNC_DISABLED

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

    // Buy 0.001 BTC for 100 USDT.
    await appDb
      .insertInto('ledger_entries')
      .values([
        {
          event_type: 'TOKEN_DIFF',
          event_id: '00000000-0000-0000-0000-000000000401',
          user_id: intentsAccountId,
          intent_hash: 'intent_1',
          token_id: 'nep141:usdt.tether-token.near',
          delta_base: '-100000000',
          block_timestamp: '2026-01-01T00:00:00.000Z',
          tx_id: 'tx1',
          receipt_id: 'rc1',
          created_at: '2026-01-01T00:00:00.000Z',
        },
        {
          event_type: 'TOKEN_DIFF',
          event_id: '00000000-0000-0000-0000-000000000402',
          user_id: intentsAccountId,
          intent_hash: 'intent_1',
          token_id: 'nep141:btc.omft.near',
          delta_base: '100000', // 0.001 BTC (8 decimals)
          block_timestamp: '2026-01-01T00:00:00.000Z',
          tx_id: 'tx1',
          receipt_id: 'rc1',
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
