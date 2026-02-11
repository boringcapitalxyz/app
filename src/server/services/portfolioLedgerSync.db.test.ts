import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../scripts/db/testDb'
import { runMigrations } from '../../../scripts/db/runMigrations'

describe('portfolioLedgerSync (db)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({ prefix: 'bucket_vitest_ledger' })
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

  it('syncs token diff rows into ledger_entries and advances verifier_sync_state', async () => {
    const intentsAccountId = 'user.near'

    const { upsertUser } = await import('@/server/store/users')
    await upsertUser({ id: intentsAccountId })

    const pages = [
      [
        {
          eventId: '00000000-0000-0000-0000-000000000501',
          intentHash: 'intent_1',
          tokenId: 'nep141:usdt.tether-token.near',
          deltaBase: '-1000000',
          usdValueSigned: '-1.00',
          usdValueAbs: '1.00',
          blockTimestamp: '2026-01-01T00:00:00.000Z',
          txId: 'tx1',
          receiptId: 'rc1',
        },
        {
          eventId: '00000000-0000-0000-0000-000000000502',
          intentHash: 'intent_1',
          tokenId: 'nep141:btc.omft.near',
          deltaBase: '100',
          usdValueSigned: '0.50',
          usdValueAbs: '0.50',
          blockTimestamp: '2026-01-01T00:00:00.000Z',
          txId: 'tx1',
          receiptId: 'rc1',
        },
      ],
      [
        {
          eventId: '00000000-0000-0000-0000-000000000503',
          intentHash: 'intent_2',
          tokenId: 'nep141:usdt.tether-token.near',
          deltaBase: '500000',
          usdValueSigned: '0.50',
          usdValueAbs: '0.50',
          blockTimestamp: '2026-01-02T00:00:00.000Z',
          txId: 'tx2',
          receiptId: 'rc2',
        },
      ],
      [],
    ]

    let calls = 0
    const fetchTokenDiffRows = () => {
      const out = pages[calls] ?? []
      calls += 1
      return Promise.resolve(out)
    }

    const { syncPortfolioLedger } =
      await import('@/server/services/portfolioLedgerSync')

    const res = await syncPortfolioLedger({
      intentsAccountId,
      fetchTokenDiffRows,
      maxRows: 10,
      batchSize: 2,
      now: new Date('2026-01-03T00:00:00.000Z'),
    })

    expect(res.fetched).toBe(3)
    expect(res.inserted).toBe(3)
    expect(calls).toBeGreaterThanOrEqual(2)

    const { getAppDb } = await import('@/server/db/appDb')
    const appDb = getAppDb()

    const rows = await appDb
      .selectFrom('ledger_entries')
      .select(['event_type', 'event_id', 'token_id'])
      .where('user_id', '=', intentsAccountId)
      .orderBy('event_id', 'asc')
      .execute()

    expect(rows).toHaveLength(3)
    expect(rows[0]).toMatchObject({
      event_type: 'TOKEN_DIFF',
      event_id: '00000000-0000-0000-0000-000000000501',
      token_id: 'nep141:usdt.tether-token.near',
    })

    const state = await appDb
      .selectFrom('verifier_sync_state')
      .select(['last_block_timestamp', 'last_event_id'])
      .where('user_id', '=', intentsAccountId)
      .executeTakeFirst()

    const lastBlockTimestampRaw = state?.last_block_timestamp as unknown
    const lastBlockTimestamp =
      lastBlockTimestampRaw instanceof Date
        ? lastBlockTimestampRaw.toISOString()
        : state?.last_block_timestamp

    expect(lastBlockTimestamp).toBe('2026-01-02T00:00:00.000Z')
    expect(state?.last_event_id).toBe('00000000-0000-0000-0000-000000000503')
  })

  it('stops syncing when the upstream cursor does not advance', async () => {
    const intentsAccountId = 'user-loop.near'
    const initialCursorTs = '2026-01-01T00:00:00.123456Z'
    const initialCursorEventId = '00000000-0000-0000-0000-000000000601'

    const { upsertUser } = await import('@/server/store/users')
    await upsertUser({ id: intentsAccountId })

    const { getAppDb } = await import('@/server/db/appDb')
    const appDb = getAppDb()
    await appDb
      .insertInto('verifier_sync_state')
      .values({
        user_id: intentsAccountId,
        last_block_timestamp: initialCursorTs,
        last_event_id: initialCursorEventId,
        updated_at: '2026-01-01T00:00:00.000Z',
      })
      .execute()

    const calls: Array<{
      sinceBlockTimestamp: string
      afterBlockTimestamp: string | null
      afterEventId: string | null
      limit: number
    }> = []

    const fetchTokenDiffRows = (args: {
      intentsAccountId: string
      sinceBlockTimestamp: string
      afterBlockTimestamp: string | null
      afterEventId: string | null
      limit: number
    }) => {
      calls.push({
        sinceBlockTimestamp: args.sinceBlockTimestamp,
        afterBlockTimestamp: args.afterBlockTimestamp,
        afterEventId: args.afterEventId,
        limit: args.limit,
      })

      return Promise.resolve([
        {
          eventId: initialCursorEventId,
          intentHash: 'intent_loop',
          tokenId: 'nep141:usdt.tether-token.near',
          deltaBase: '1000000',
          usdValueSigned: '1.00',
          usdValueAbs: '1.00',
          blockTimestamp: initialCursorTs,
          txId: 'tx-loop',
          receiptId: 'rc-loop',
        },
      ])
    }

    const { syncPortfolioLedger } =
      await import('@/server/services/portfolioLedgerSync')

    const res = await syncPortfolioLedger({
      intentsAccountId,
      fetchTokenDiffRows,
      maxRows: 10_000,
      batchSize: 1_000,
      now: new Date('2026-01-03T00:00:00.000Z'),
    })

    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({
      sinceBlockTimestamp: initialCursorTs,
      afterBlockTimestamp: initialCursorTs,
      afterEventId: initialCursorEventId,
    })
    expect(res.fetched).toBe(0)
    expect(res.inserted).toBe(0)

    const ledgerRows = await appDb
      .selectFrom('ledger_entries')
      .select(['event_id'])
      .where('user_id', '=', intentsAccountId)
      .execute()

    expect(ledgerRows).toHaveLength(0)
  })
})
