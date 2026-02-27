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

function toDbInterval(interval: SeriesInterval): '1d' | '1h' {
  return interval === 'hour' ? '1h' : '1d'
}

function intervalAliases(interval: SeriesInterval): Array<string> {
  // Keep backward-compatibility with any legacy rows written as "day"/"hour".
  return interval === 'hour' ? ['1h', 'hour'] : ['1d', 'day']
}

function benchmarkSourceRank(source: string): number {
  if (source === 'manual') return 0
  if (source === 'stooq') return 1
  if (source === 'coingecko') return 2
  return 3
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
  const interval = toDbInterval(args.interval)

  await db
    .insertInto('benchmark_price_points')
    .values(
      args.points.map((p) => ({
        benchmark_id: args.benchmarkId,
        interval,
        t: p.t.toISOString(),
        value_usd: String(p.valueUsd),
        source: args.source,
        fetched_at: fetchedAt.toISOString(),
      })),
    )
    .onConflict((oc) =>
      oc.columns(['benchmark_id', 'interval', 't', 'source']).doUpdateSet({
        value_usd: sql`excluded.value_usd`,
        fetched_at: sql`excluded.fetched_at`,
      }),
    )
    .execute()
}

export async function readBenchmarkPricePoints(args: {
  benchmarkId: string
  interval: SeriesInterval
  since: Date
  allowedSources?: Array<string>
}): Promise<Array<BenchmarkPoint>> {
  if (!isAppDbConfigured()) return []

  const db = getAppDb()
  const intervals = intervalAliases(args.interval)
  const allowedSources = Array.from(
    new Set(
      (args.allowedSources ?? [])
        .map((source) => source.trim())
        .filter((source) => source.length > 0),
    ),
  )
  if (args.allowedSources && allowedSources.length === 0) return []

  let query = db
    .selectFrom('benchmark_price_points')
    .select(['t', 'value_usd', 'source'])
    .where('benchmark_id', '=', args.benchmarkId)
    .where('interval', 'in', intervals)
    .where('t', '>=', args.since.toISOString())
  if (allowedSources.length > 0) {
    query = query.where('source', 'in', allowedSources)
  }

  const rows = await query
    .orderBy('t', 'asc')
    .orderBy(
      sql`CASE source WHEN 'manual' THEN 0 WHEN 'stooq' THEN 1 WHEN 'coingecko' THEN 2 ELSE 3 END`,
      'asc',
    )
    .execute()

  const byTimestamp = new Map<
    string,
    { t: Date; valueUsd: number; sourceRank: number }
  >()
  for (const row of rows) {
    const t = new Date(row.t)
    if (Number.isNaN(t.getTime())) continue
    const value = Number(row.value_usd)
    if (!Number.isFinite(value)) continue
    const key = t.toISOString()
    const rank = benchmarkSourceRank(row.source)
    const existing = byTimestamp.get(key)
    if (!existing || rank < existing.sourceRank) {
      byTimestamp.set(key, { t, valueUsd: value, sourceRank: rank })
    }
  }

  return Array.from(byTimestamp.values())
    .sort((a, b) => a.t.getTime() - b.t.getTime())
    .map((row) => ({ t: row.t, valueUsd: row.valueUsd }))
}
