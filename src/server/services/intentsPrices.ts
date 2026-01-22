import { z } from 'zod'

import type { BenchmarkPoint } from '@/shared/domain/types'
import { getPikespeakDbPool } from '@/server/db/pikespeak'
import { getOrSetCache } from '@/server/lib/cache'

const DaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const HourSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}$/)

const PriceRowSchema = z.object({
  day: DaySchema,
  close_price: z.string().min(1),
})

const HourlyPriceRowSchema = z.object({
  hour: HourSchema,
  close_price: z.string().min(1),
})

export async function getIntentTokenUsdSeries(args: {
  tokenId: string
  days: number
}): Promise<Array<BenchmarkPoint>> {
  return await getOrSetCache({
    key: `pikespeak:px:series:${args.tokenId}:${args.days}`,
    ttlMs: 60_000,
    factory: async () => {
      const pool = getPikespeakDbPool()

      const res = await pool.query<z.infer<typeof PriceRowSchema>>(
        `
          SELECT
            to_char(price_timestamp, 'YYYY-MM-DD') AS day,
            (array_agg(close_price ORDER BY price_timestamp DESC))[1]::text AS close_price
          FROM gold.px_asset_price
          WHERE asset_id = $1
            AND lower(quote_asset) = 'usd'
            AND price_timestamp >= NOW() - ($2::int * interval '1 day')
          GROUP BY day
          ORDER BY day ASC
        `,
        [args.tokenId, args.days],
      )

      const rows = z.array(PriceRowSchema).parse(res.rows)

      return rows.map((r) => ({
        t: new Date(`${r.day}T00:00:00Z`),
        valueUsd: Number(r.close_price),
      }))
    },
  })
}

export async function getIntentTokenUsdHourlySeries(args: {
  tokenId: string
  hours: number
}): Promise<Array<BenchmarkPoint>> {
  return await getOrSetCache({
    key: `pikespeak:px:series:${args.tokenId}:${args.hours}:hourly`,
    ttlMs: 60_000,
    factory: async () => {
      const pool = getPikespeakDbPool()

      const res = await pool.query<z.infer<typeof HourlyPriceRowSchema>>(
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
        [args.tokenId, Math.max(1, args.hours)],
      )

      const rows = z.array(HourlyPriceRowSchema).parse(res.rows)

      return rows.map((r) => ({
        t: new Date(`${r.hour}:00:00Z`),
        valueUsd: Number(r.close_price),
      }))
    },
  })
}
