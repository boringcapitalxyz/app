// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../scripts/db/testDb'
import { runMigrations } from '../../../scripts/db/runMigrations'

describe('benchmark price points (postgres)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({
      prefix: 'bucket_vitest_benchmark_price_points',
    })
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

  it('filters benchmark reads to an allowed source set', async () => {
    const { readBenchmarkPricePoints, upsertBenchmarkPricePoints } =
      await import('@/server/services/benchmarkPricePoints')

    const t1 = new Date('2026-02-24T00:00:00.000Z')
    const t2 = new Date('2026-02-25T00:00:00.000Z')

    await upsertBenchmarkPricePoints({
      benchmarkId: 'sp500',
      interval: 'day',
      source: 'stooq',
      points: [{ t: t1, valueUsd: 6_900 }],
    })
    await upsertBenchmarkPricePoints({
      benchmarkId: 'sp500',
      interval: 'day',
      source: 'coingecko',
      points: [
        { t: t1, valueUsd: 690 },
        { t: t2, valueUsd: 691 },
      ],
    })

    const since = new Date('2026-02-20T00:00:00.000Z')

    const all = await readBenchmarkPricePoints({
      benchmarkId: 'sp500',
      interval: 'day',
      since,
    })
    expect(all.map((point) => [point.t.toISOString(), point.valueUsd])).toEqual(
      [
        ['2026-02-24T00:00:00.000Z', 6_900],
        ['2026-02-25T00:00:00.000Z', 691],
      ],
    )

    const stooqOnly = await readBenchmarkPricePoints({
      benchmarkId: 'sp500',
      interval: 'day',
      since,
      allowedSources: ['manual', 'stooq'],
    })
    expect(
      stooqOnly.map((point) => [point.t.toISOString(), point.valueUsd]),
    ).toEqual([['2026-02-24T00:00:00.000Z', 6_900]])
  })
})
