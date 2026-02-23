import { z } from 'zod'

import type { BenchmarkPoint } from '@/shared/domain/types'

import { getDbDataPool, isDbDataConfigured } from '@/server/integrations/dbData'
import { getOrSetCache } from '@/server/lib/cache'

const CACHE_TTL_MS = 60_000

const DaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const HourSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}$/)

const DailyPriceRowSchema = z.object({
  day: DaySchema,
  close_price: z.string().min(1),
})

const HourlyPriceRowSchema = z.object({
  hour: HourSchema,
  close_price: z.string().min(1),
})

function normalizeDays(input: number): number {
  return Math.max(1, Math.min(3650, Math.trunc(input)))
}

function normalizeHours(input: number): number {
  return Math.max(1, Math.min(24 * 3650, Math.trunc(input)))
}

function parsePrice(value: string): number | null {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return null
  return n
}

export async function getDbDataTokenUsdSeries(args: {
  tokenId: string
  days: number
}): Promise<Array<BenchmarkPoint>> {
  const tokenId = args.tokenId.trim()
  if (!tokenId) return []
  if (!isDbDataConfigured()) return []

  const days = normalizeDays(args.days)

  return await getOrSetCache({
    key: `dbdata:px:series:${tokenId}:${days}`,
    ttlMs: CACHE_TTL_MS,
    factory: async () => {
      const pool = getDbDataPool()
      const res = await pool.query(
        `
          SELECT
            to_char(price_timestamp AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
            (array_agg(close_price ORDER BY price_timestamp DESC))[1]::text AS close_price
          FROM gold.px_asset_price
          WHERE asset_id = $1
            AND lower(quote_asset) = 'usd'
            AND price_timestamp >= NOW() - ($2::int * interval '1 day')
          GROUP BY day
          ORDER BY day ASC
        `,
        [tokenId, days],
      )

      const rows = z.array(DailyPriceRowSchema).parse(res.rows)

      return rows
        .map((row) => {
          const valueUsd = parsePrice(row.close_price)
          if (valueUsd === null) return null
          return {
            t: new Date(`${row.day}T00:00:00Z`),
            valueUsd,
          }
        })
        .filter((row): row is BenchmarkPoint => Boolean(row))
    },
  })
}

export async function getDbDataTokenUsdHourlySeries(args: {
  tokenId: string
  hours: number
}): Promise<Array<BenchmarkPoint>> {
  const tokenId = args.tokenId.trim()
  if (!tokenId) return []
  if (!isDbDataConfigured()) return []

  const hours = normalizeHours(args.hours)

  return await getOrSetCache({
    key: `dbdata:px:series:${tokenId}:${hours}:hourly`,
    ttlMs: CACHE_TTL_MS,
    factory: async () => {
      const pool = getDbDataPool()
      const res = await pool.query(
        `
          SELECT
            to_char(price_timestamp AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24') AS hour,
            (array_agg(close_price ORDER BY price_timestamp DESC))[1]::text AS close_price
          FROM gold.px_asset_price
          WHERE asset_id = $1
            AND lower(quote_asset) = 'usd'
            AND price_timestamp >= NOW() - ($2::int * interval '1 hour')
          GROUP BY hour
          ORDER BY hour ASC
        `,
        [tokenId, hours],
      )

      const rows = z.array(HourlyPriceRowSchema).parse(res.rows)

      return rows
        .map((row) => {
          const valueUsd = parsePrice(row.close_price)
          if (valueUsd === null) return null
          return {
            t: new Date(`${row.hour}:00:00Z`),
            valueUsd,
          }
        })
        .filter((row): row is BenchmarkPoint => Boolean(row))
    },
  })
}
