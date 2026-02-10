// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import pg from 'pg'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../scripts/db/testDb'
import { runMigrations } from '../../../scripts/db/runMigrations'

const { Client } = pg

describe('baskets store (postgres)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({ prefix: 'bucket_vitest_baskets' })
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

  it('seeds the default baskets', async () => {
    const { listBaskets } = await import('@/server/store/baskets')
    const baskets = await listBaskets()
    const ids = baskets.map((b) => b.id).sort()
    expect(ids).toEqual(
      expect.arrayContaining(['left-curve', 'most-traded', 'privacy']),
    )

    const client = new Client({ connectionString: db.databaseUrl })
    await client.connect()
    try {
      const res = await client.query<{ count: string }>(
        'select count(*)::text as count from basket_versions',
      )
      expect(Number(res.rows[0]?.count ?? '0')).toBeGreaterThanOrEqual(3)
    } finally {
      await client.end()
    }
  })

  it('creates and fetches a custom basket', async () => {
    const { createBasket, getBasketById } =
      await import('@/server/store/baskets')
    const { upsertUser } = await import('@/server/store/users')

    const ownerAccountId = '0'.repeat(64)
    await upsertUser({ id: ownerAccountId })
    await createBasket({
      id: 'custom-basket',
      ownerAccountId,
      name: 'Custom basket',
      description: 'My custom basket',
      riskTag: 'custom',
      benchmarkIds: ['bitcoin', 'sp500'],
      components: [{ assetId: 'nep141:wrap.near', weightBps: 10_000 }],
    })

    const record = await getBasketById('custom-basket')
    expect(record?.basket.id).toBe('custom-basket')
    expect(record?.basket.components).toHaveLength(1)
    expect(record?.basket.components[0]?.assetId).toBe('nep141:wrap.near')
    expect(record?.basket.components[0]?.weightBps).toBe(10_000)
    expect(record?.pageConfig.compareDays).toBeGreaterThan(0)

    const client = new Client({ connectionString: db.databaseUrl })
    await client.connect()
    try {
      const versionRes = await client.query<{
        basket_id: string
        version: number
      }>(
        'select basket_id, version from basket_versions where basket_id = $1',
        ['custom-basket'],
      )
      expect(versionRes.rowCount).toBe(1)
      expect(versionRes.rows[0]?.version).toBe(1)

      const componentsRes = await client.query<{ count: string }>(
        'select count(*)::text as count from basket_version_components where basket_id = $1 and version = 1',
        ['custom-basket'],
      )
      expect(Number(componentsRes.rows[0]?.count ?? '0')).toBe(1)
    } finally {
      await client.end()
    }
  })
})
