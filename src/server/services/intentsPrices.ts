import { sql } from 'kysely'
import { z } from 'zod'

import type { BenchmarkPoint } from '@/shared/domain/types'

import { coinGeckoMarketChart } from '@/server/integrations/coingecko'
import { getAppDb } from '@/server/db/appDb'
import { getOrSetCache } from '@/server/lib/cache'
import {
  ensureV2TokenRegistryFresh,
  getV2TokenRegistryRow,
} from '@/server/services/tokenRegistry'
import { formatUtcHourKey, formatUtcYMD } from '@/shared/format'

type PriceInterval = '1h' | '1d'
type PriceSource = 'coingecko' | 'oneclick' | 'manual'

type PricePointRow = {
  token_id: string
  interval: PriceInterval
  t: string
  price_usd: string
  source: PriceSource
  fetched_at: string
}

const CoinGeckoMarketChartSchema = z.object({
  prices: z.array(z.tuple([z.number(), z.number()])),
})

function sourceRank(source: string): number {
  if (source === 'manual') return 0
  if (source === 'coingecko') return 1
  if (source === 'oneclick') return 2
  return 3
}

function coingeckoIntervalForPriceInterval(
  interval: PriceInterval,
): 'daily' | 'hourly' {
  return interval === '1h' ? 'hourly' : 'daily'
}

function toBucketDate(t: Date, interval: PriceInterval): Date {
  if (interval === '1h') {
    return new Date(
      Date.UTC(
        t.getUTCFullYear(),
        t.getUTCMonth(),
        t.getUTCDate(),
        t.getUTCHours(),
      ),
    )
  }

  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()))
}

function bucketKey(t: Date, interval: PriceInterval): string {
  return interval === '1h' ? formatUtcHourKey(t) : formatUtcYMD(t)
}

function dedupeBuckets(
  rows: Array<{ t: Date; valueUsd: number; source: string }>,
  interval: PriceInterval,
): Array<BenchmarkPoint> {
  const chosen = new Map<
    string,
    { t: Date; valueUsd: number; source: string; rank: number }
  >()

  for (const row of rows) {
    const key = bucketKey(row.t, interval)
    const rank = sourceRank(row.source)
    const existing = chosen.get(key)

    if (!existing || rank < existing.rank) {
      chosen.set(key, {
        t: toBucketDate(row.t, interval),
        valueUsd: row.valueUsd,
        source: row.source,
        rank,
      })
    }
  }

  return Array.from(chosen.values())
    .sort((a, b) => a.t.getTime() - b.t.getTime())
    .map((row) => ({ t: row.t, valueUsd: row.valueUsd }))
}

function parseCoinGeckoPoints(
  raw: unknown,
): Array<{ t: Date; valueUsd: number }> {
  const parsed = CoinGeckoMarketChartSchema.parse(raw)

  return parsed.prices
    .map(([ts, price]) => ({ t: new Date(ts), valueUsd: price }))
    .filter(
      (row) =>
        Number.isFinite(row.t.getTime()) &&
        Number.isFinite(row.valueUsd) &&
        row.valueUsd > 0,
    )
    .sort((a, b) => a.t.getTime() - b.t.getTime())
}

function normalizeDays(input: number): number {
  return Math.max(1, Math.min(3650, Math.trunc(input)))
}

function normalizeHours(input: number): number {
  return Math.max(1, Math.min(24 * 3650, Math.trunc(input)))
}

function toNumberOrNull(raw: string): number | null {
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : null
}

export async function upsertIntentTokenPricePoints(args: {
  tokenId: string
  interval: PriceInterval
  source: PriceSource
  points: Array<{ t: Date; valueUsd: number }>
  fetchedAt?: Date
}): Promise<void> {
  const tokenId = args.tokenId.trim()
  if (!tokenId) return

  const fetchedAt = (args.fetchedAt ?? new Date()).toISOString()
  const rows = args.points
    .filter(
      (point) =>
        Number.isFinite(point.t.getTime()) &&
        Number.isFinite(point.valueUsd) &&
        point.valueUsd > 0,
    )
    .map((point) => ({
      token_id: tokenId,
      interval: args.interval,
      t: toBucketDate(point.t, args.interval).toISOString(),
      price_usd: String(point.valueUsd),
      source: args.source,
      fetched_at: fetchedAt,
    }))

  if (rows.length === 0) return

  const db = getAppDb()
  await db
    .insertInto('v2_token_price_points')
    .values(rows)
    .onConflict((oc) =>
      oc.columns(['token_id', 'interval', 't', 'source']).doUpdateSet({
        price_usd: sql`excluded.price_usd`,
        fetched_at: sql`excluded.fetched_at`,
      }),
    )
    .execute()
}

async function syncCoinGeckoIntoAppDb(args: {
  tokenId: string
  interval: PriceInterval
  days: number
}): Promise<void> {
  const tokenId = args.tokenId.trim()
  if (!tokenId) return

  await getOrSetCache({
    key: `v2:px:sync:${tokenId}:${args.interval}:${args.days}`,
    ttlMs: 5 * 60 * 1000,
    factory: async () => {
      try {
        await ensureV2TokenRegistryFresh()
      } catch {
        // Best-effort sync.
      }

      const token = await getV2TokenRegistryRow(tokenId)
      const coinGeckoId = token?.coingecko_id?.trim()
      if (!coinGeckoId) return false

      const raw = await coinGeckoMarketChart({
        id: coinGeckoId,
        vsCurrency: 'usd',
        days: args.days,
        interval: coingeckoIntervalForPriceInterval(args.interval),
      })

      const points = parseCoinGeckoPoints(raw)
      await upsertIntentTokenPricePoints({
        tokenId,
        interval: args.interval,
        source: 'coingecko',
        points,
      })

      return true
    },
  })
}

async function readSeriesFromAppDb(args: {
  tokenId: string
  interval: PriceInterval
  since: Date
}): Promise<Array<BenchmarkPoint>> {
  const db = getAppDb()
  const rows = await db
    .selectFrom('v2_token_price_points')
    .select(['t', 'price_usd', 'source'])
    .where('token_id', '=', args.tokenId)
    .where('interval', '=', args.interval)
    .where('t', '>=', args.since.toISOString())
    .orderBy('t', 'asc')
    .execute()

  const normalizedRows = rows
    .map((row) => {
      const t = new Date(row.t)
      const price = toNumberOrNull(row.price_usd)
      if (!Number.isFinite(t.getTime()) || price === null || price <= 0) {
        return null
      }
      return {
        t,
        valueUsd: price,
        source: row.source,
      }
    })
    .filter((row): row is { t: Date; valueUsd: number; source: string } =>
      Boolean(row),
    )

  return dedupeBuckets(normalizedRows, args.interval)
}

export async function getIntentTokenUsdSeries(args: {
  tokenId: string
  days: number
  refresh?: boolean
}): Promise<Array<BenchmarkPoint>> {
  const days = normalizeDays(args.days)
  const shouldRefresh = args.refresh ?? true

  if (shouldRefresh) {
    try {
      await syncCoinGeckoIntoAppDb({
        tokenId: args.tokenId,
        interval: '1d',
        days,
      })
    } catch {
      // Best-effort. Existing DB points may still satisfy callers.
    }
  }

  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
  return await readSeriesFromAppDb({
    tokenId: args.tokenId,
    interval: '1d',
    since,
  })
}

export async function getIntentTokenUsdHourlySeries(args: {
  tokenId: string
  hours: number
  refresh?: boolean
}): Promise<Array<BenchmarkPoint>> {
  const hours = normalizeHours(args.hours)
  const days = Math.max(1, Math.ceil(hours / 24))
  const shouldRefresh = args.refresh ?? true

  if (shouldRefresh) {
    try {
      await syncCoinGeckoIntoAppDb({
        tokenId: args.tokenId,
        interval: '1h',
        days,
      })
    } catch {
      // Best-effort. Existing DB points may still satisfy callers.
    }
  }

  const since = new Date(Date.now() - hours * 60 * 60 * 1000)
  return await readSeriesFromAppDb({
    tokenId: args.tokenId,
    interval: '1h',
    since,
  })
}

export async function getLatestIntentTokenUsdPrices(args: {
  tokenIds: Array<string>
}): Promise<Map<string, number>> {
  const tokenIds = Array.from(
    new Set(args.tokenIds.map((tokenId) => tokenId.trim()).filter(Boolean)),
  )
  if (tokenIds.length === 0) return new Map()

  const db = getAppDb()
  const rows = (await db
    .selectFrom('v2_token_price_points')
    .select(['token_id', 'price_usd'])
    .where('token_id', 'in', tokenIds)
    .orderBy('token_id', 'asc')
    .orderBy('t', 'desc')
    .orderBy(
      sql`CASE source WHEN 'manual' THEN 0 WHEN 'coingecko' THEN 1 WHEN 'oneclick' THEN 2 ELSE 3 END`,
      'asc',
    )
    .execute()) as Array<Pick<PricePointRow, 'token_id' | 'price_usd'>>

  const out = new Map<string, number>()
  for (const row of rows) {
    if (out.has(row.token_id)) continue
    const price = toNumberOrNull(row.price_usd)
    if (price === null || price <= 0) continue
    out.set(row.token_id, price)
  }

  return out
}
