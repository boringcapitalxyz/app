import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../../scripts/db/testDb'
import { runMigrations } from '../../../../scripts/db/runMigrations'

import { portfolioRouter } from './portfolio'

import { createTRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'

const { oneClickTokensMock } = vi.hoisted(() => ({
  oneClickTokensMock: vi.fn(),
}))

vi.mock('@/server/services/oneclickTokens', () => ({
  getOneClickTokenList: oneClickTokensMock,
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

describe('portfolioRouter.getSnapshot (db)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    process.env.PORTFOLIO_SYNC_DISABLED = '1'

    db = await createEphemeralDatabase({
      prefix: 'bucket_vitest_portfolio_trpc',
    })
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

  it('returns holdings + pnl derived from ledger entries', async () => {
    const intentsAccountId = 'user.near'

    const { upsertUser } = await import('@/server/store/users')
    await upsertUser({ id: intentsAccountId })

    const { getAppDb } = await import('@/server/db/appDb')
    const appDb = getAppDb()

    await appDb
      .insertInto('ledger_entries')
      .values([
        {
          event_type: 'TOKEN_DIFF',
          event_id: '00000000-0000-0000-0000-000000000601',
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
          event_id: '00000000-0000-0000-0000-000000000602',
          user_id: intentsAccountId,
          intent_hash: 'intent_1',
          token_id: 'nep141:btc.omft.near',
          delta_base: '100000', // 0.001 BTC
          block_timestamp: '2026-01-01T00:00:00.000Z',
          tx_id: 'tx1',
          receipt_id: 'rc1',
          created_at: '2026-01-01T00:00:00.000Z',
        },
      ])
      .execute()

    const trpc = createTRPCRouter({ portfolio: portfolioRouter })
    const caller = trpc.createCaller(makeTestContext())

    const snapshot = await caller.portfolio.getSnapshot({ intentsAccountId })

    expect(snapshot.holdings.length).toBeGreaterThan(0)
    expect(snapshot.pnl).toMatchObject({
      costBasisUsd: '100.00',
      valueUsd: '50.00',
      pnlUsd: '-50.00',
    })
  })

  it('exports CSV history of ledger entries', async () => {
    const intentsAccountId = 'user.near'

    const trpc = createTRPCRouter({ portfolio: portfolioRouter })
    const caller = trpc.createCaller(makeTestContext())

    const res = await caller.portfolio.exportHistoryCsv({
      intentsAccountId,
      limit: 10,
    })

    expect(res.filename).toMatch(/bucket_history_/)
    expect(res.csv).toContain('block_timestamp,event_type,event_id')
    expect(res.csv).toContain('TOKEN_DIFF')
    expect(res.csv).toContain('nep141:btc.omft.near')
  })
})
