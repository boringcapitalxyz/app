// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import pg from 'pg'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../scripts/db/testDb'
import { runMigrations } from '../../../scripts/db/runMigrations'

const { Client } = pg

describe('investments store (postgres)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({ prefix: 'bucket_vitest_investments' })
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

  it('parses bigint block heights from postgres rows', async () => {
    const { createInvestmentForBucket, getInvestmentById } =
      await import('@/server/store/investments')
    const { upsertUser } = await import('@/server/store/users')

    const intentsAccountId = '1'.repeat(64)
    await upsertUser({ id: intentsAccountId })
    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
    })

    const client = new Client({ connectionString: db.databaseUrl })
    await client.connect()
    try {
      await client.query(
        `
          update investments
          set open_block_height = $1, close_block_height = $2
          where id = $3
        `,
        ['123', '456', investment.id],
      )
    } finally {
      await client.end()
    }

    const loaded = await getInvestmentById(investment.id)
    expect(loaded?.openBlockHeight).toBe(123)
    expect(loaded?.closeBlockHeight).toBe(456)
  })

  it('persists and reads per-investment component snapshots', async () => {
    const { createInvestmentForBucket, getInvestmentById } =
      await import('@/server/store/investments')
    const { upsertUser } = await import('@/server/store/users')

    const intentsAccountId = '2'.repeat(64)
    await upsertUser({ id: intentsAccountId })

    const snapshot = [
      { assetId: 'nep141:btc.omft.near', weightBps: 6_500 },
      { assetId: 'nep141:eth.omft.near', weightBps: 3_500 },
    ] as const

    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
      componentsSnapshot: snapshot.map((component) => ({ ...component })),
    })

    const loaded = await getInvestmentById(investment.id)
    expect(loaded?.componentsSnapshot).toEqual(snapshot)
  })

  it('canonicalizes and merges legacy snapshot aliases', async () => {
    const { createInvestmentForBucket, getInvestmentById } =
      await import('@/server/store/investments')
    const { upsertUser } = await import('@/server/store/users')

    const intentsAccountId = '4'.repeat(64)
    await upsertUser({ id: intentsAccountId })

    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
      componentsSnapshot: [
        { assetId: '1cs_v1:near:nep141:zec.omft.near', weightBps: 2_000 },
        { assetId: 'nep141:zec.omft.near', weightBps: 3_000 },
        { assetId: 'nep141:btc.omft.near', weightBps: 5_000 },
      ],
    })

    const loaded = await getInvestmentById(investment.id)
    expect(loaded?.componentsSnapshot).toEqual([
      { assetId: 'nep141:zec.omft.near', weightBps: 5_000 },
      { assetId: 'nep141:btc.omft.near', weightBps: 5_000 },
    ])
  })

  it('does not overwrite pending_order_id while an order is already in flight', async () => {
    const { createInvestmentForBucket, getInvestmentById, setPendingOrder } =
      await import('@/server/store/investments')
    const { upsertUser } = await import('@/server/store/users')

    const intentsAccountId = '3'.repeat(64)
    await upsertUser({ id: intentsAccountId })

    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
    })

    const firstPendingOrderId = '00000000-0000-0000-0000-000000000931'
    const secondPendingOrderId = '00000000-0000-0000-0000-000000000932'

    const firstSet = await setPendingOrder({
      investmentId: investment.id,
      pendingOrderId: firstPendingOrderId,
      expectedStatus: 'OPEN',
    })
    const secondSet = await setPendingOrder({
      investmentId: investment.id,
      pendingOrderId: secondPendingOrderId,
      expectedStatus: 'OPEN',
    })

    expect(firstSet).toBe(true)
    expect(secondSet).toBe(false)

    const loaded = await getInvestmentById(investment.id)
    expect(loaded?.pendingOrderId).toBe(firstPendingOrderId)
  })

  it('marks OPEN investments as CLOSED drafts for the owner wallet', async () => {
    const {
      createInvestmentForBucket,
      getInvestmentById,
      closeOpenInvestmentForOwner,
    } = await import('@/server/store/investments')
    const { upsertUser } = await import('@/server/store/users')

    const intentsAccountId = '5'.repeat(64)
    await upsertUser({ id: intentsAccountId })

    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
    })
    const closedAt = new Date('2026-02-01T00:00:00.000Z')

    await expect(
      closeOpenInvestmentForOwner({
        investmentId: investment.id,
        intentsAccountId,
        now: closedAt,
      }),
    ).resolves.toBe(true)

    await expect(getInvestmentById(investment.id)).resolves.toMatchObject({
      id: investment.id,
      status: 'CLOSED',
      closeAt: closedAt,
      openOrderId: undefined,
      closeOrderId: undefined,
    })
  })

  it('does not close OPEN draft when owner wallet does not match', async () => {
    const {
      createInvestmentForBucket,
      getInvestmentById,
      closeOpenInvestmentForOwner,
    } = await import('@/server/store/investments')
    const { upsertUser } = await import('@/server/store/users')

    const intentsAccountId = '6'.repeat(64)
    const notOwnerIntentsAccountId = '7'.repeat(64)
    await upsertUser({ id: intentsAccountId })
    await upsertUser({ id: notOwnerIntentsAccountId })

    const investment = await createInvestmentForBucket({
      intentsAccountId,
      bucketId: 'left-curve',
    })

    await expect(
      closeOpenInvestmentForOwner({
        investmentId: investment.id,
        intentsAccountId: notOwnerIntentsAccountId,
      }),
    ).resolves.toBe(false)

    await expect(getInvestmentById(investment.id)).resolves.toMatchObject({
      id: investment.id,
      status: 'OPEN',
      closeAt: undefined,
    })
  })
})
