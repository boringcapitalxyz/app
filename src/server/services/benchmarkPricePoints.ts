import { sql } from 'kysely'

import type { BenchmarkPoint } from '@/shared/domain/types'

import { getAppDb } from '@/server/db/appDb'
import { getServerEnv } from '@/server/env'

type SeriesInterval = 'day' | 'hour'

function isAppDbConfigured(): boolean {
  try {
    const env = getServerEnv()
    return Boolean(env.APP_DATABASE_URL)
  } catch {
    return false
  }
}

export async function upsertBenchmarkPricePoints(args: {
  benchmarkId: string
  interval: SeriesInterval
  source: string
  points: Array<BenchmarkPoint>
  fetchedAt?: Date
}): Promise<void> {
  if (!isAppDbConfigured()) return
  if (args.points.length === 0) return

  const fetchedAt = args.fetchedAt ?? new Date()
  const db = getAppDb()

  await db
    .insertInto('benchmark_price_points')
    .values(
      args.points.map((p) => ({
        benchmark_id: args.benchmarkId,
        interval: args.interval,
        t: p.t.toISOString(),
        value_usd: String(p.valueUsd),
        source: args.source,
        fetched_at: fetchedAt.toISOString(),
      })),
    )
    .onConflict((oc) =>
      oc.columns(['benchmark_id', 'interval', 't']).doUpdateSet({
        value_usd: sql`excluded.value_usd`,
        source: sql`excluded.source`,
        fetched_at: sql`excluded.fetched_at`,
      }),
    )
    .execute()
}

export async function readBenchmarkPricePoints(args: {
  benchmarkId: string
  interval: SeriesInterval
  since: Date
}): Promise<Array<BenchmarkPoint>> {
  if (!isAppDbConfigured()) return []

  const db = getAppDb()
  const rows = await db
    .selectFrom('benchmark_price_points')
    .select(['t', 'value_usd'])
    .where('benchmark_id', '=', args.benchmarkId)
    .where('interval', '=', args.interval)
    .where('t', '>=', args.since.toISOString())
    .orderBy('t', 'asc')
    .execute()

  const out: Array<BenchmarkPoint> = []
  for (const row of rows) {
    const t = new Date(row.t)
    if (Number.isNaN(t.getTime())) continue
    const value = Number(row.value_usd)
    if (!Number.isFinite(value)) continue
    out.push({ t, valueUsd: value })
  }
  return out
}
