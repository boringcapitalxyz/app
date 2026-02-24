// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import pg from 'pg'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../scripts/db/testDb'
import { runMigrations } from '../../../scripts/db/runMigrations'

const { Client } = pg

describe('buckets store (postgres)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({ prefix: 'bucket_vitest_buckets' })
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

  it('seeds the default buckets', async () => {
    const { listBuckets } = await import('@/server/store/buckets')
    const buckets = await listBuckets()
    const ids = buckets.map((b) => b.id).sort()
    expect(ids).toEqual(
      expect.arrayContaining(['left-curve', 'most-traded', 'trinity-bucket']),
    )

    const client = new Client({ connectionString: db.databaseUrl })
    await client.connect()
    try {
      const res = await client.query<{ count: string }>(
        'select count(*)::text as count from bucket_versions',
      )
      expect(Number(res.rows[0]?.count ?? '0')).toBeGreaterThanOrEqual(3)
    } finally {
      await client.end()
    }
  })

  it('creates and fetches a custom bucket', async () => {
    const { createBucket, getBucketById } =
      await import('@/server/store/buckets')
    const { upsertUser } = await import('@/server/store/users')

    const ownerAccountId = '0'.repeat(64)
    await upsertUser({ id: ownerAccountId })
    await createBucket({
      id: 'custom-bucket',
      ownerAccountId,
      name: 'Custom bucket',
      description: 'My custom bucket',
      riskTag: 'custom',
      benchmarkIds: ['bitcoin', 'sp500'],
      components: [{ assetId: 'nep141:wrap.near', weightBps: 10_000 }],
    })

    const record = await getBucketById('custom-bucket')
    expect(record?.bucket.id).toBe('custom-bucket')
    expect(record?.bucket.components).toHaveLength(1)
    expect(record?.bucket.components[0]?.assetId).toBe('nep141:wrap.near')
    expect(record?.bucket.components[0]?.weightBps).toBe(10_000)
    expect(record?.pageConfig.compareDays).toBeGreaterThan(0)

    const client = new Client({ connectionString: db.databaseUrl })
    await client.connect()
    try {
      const versionRes = await client.query<{
        bucket_id: string
        version: number
      }>(
        'select bucket_id, version from bucket_versions where bucket_id = $1',
        ['custom-bucket'],
      )
      expect(versionRes.rowCount).toBe(1)
      expect(versionRes.rows[0]?.version).toBe(1)

      const componentsRes = await client.query<{ count: string }>(
        'select count(*)::text as count from bucket_version_components where bucket_id = $1 and version = 1',
        ['custom-bucket'],
      )
      expect(Number(componentsRes.rows[0]?.count ?? '0')).toBe(1)
    } finally {
      await client.end()
    }
  })

  it('canonicalizes deterministic near 1cs aliases on write and read', async () => {
    const { createBucket, getBucketById } =
      await import('@/server/store/buckets')
    const { upsertUser } = await import('@/server/store/users')

    const ownerAccountId = '1'.repeat(64)
    await upsertUser({ id: ownerAccountId })

    await createBucket({
      id: 'custom-bucket-near-alias',
      ownerAccountId,
      name: 'Custom near alias bucket',
      description: 'Uses a 1cs near alias',
      riskTag: 'custom',
      benchmarkIds: ['bitcoin'],
      components: [
        {
          assetId: '1cs_v1:near:nep141:zec.omft.near',
          weightBps: 10_000,
        },
      ],
    })

    const record = await getBucketById('custom-bucket-near-alias')
    expect(record?.bucket.components).toEqual([
      { assetId: 'nep141:zec.omft.near', weightBps: 10_000 },
    ])
  })
})
