import { z } from 'zod'

import { coinGeckoCoinsMarkets } from '@/server/integrations/coingecko'
import { getOrSetCache } from '@/server/lib/cache'
import { getCoinGeckoIdForAssetId } from '@/server/services/assetIdToCoingecko'

const CoinGeckoMarketRowSchema = z.object({
  id: z.string().min(1),
  current_price: z.number().finite(),
  price_change_24h: z.number().finite().nullable().optional(),
  price_change_percentage_1h_in_currency: z
    .number()
    .finite()
    .nullable()
    .optional(),
  price_change_percentage_24h_in_currency: z
    .number()
    .finite()
    .nullable()
    .optional(),
  price_change_percentage_7d_in_currency: z
    .number()
    .finite()
    .nullable()
    .optional(),
})

const COINGECKO_MARKET_STATS_TTL_MS = 60 * 1000

export type BucketComponentMarketStats = {
  priceUsd?: number
  change24hUsd?: number
  change1hPct?: number
  change24hPct?: number
  change7dPct?: number
}

function toFiniteNumber(value: number | null | undefined): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  return value
}

async function getStatsByCoinId(
  ids: Array<string>,
): Promise<Map<string, BucketComponentMarketStats>> {
  const uniqueIds = Array.from(
    new Set(ids.map((id) => id.trim()).filter(Boolean)),
  ).sort()
  if (uniqueIds.length === 0) return new Map()

  return await getOrSetCache({
    key: `coingecko:markets:usd:${uniqueIds.join(',')}`,
    ttlMs: COINGECKO_MARKET_STATS_TTL_MS,
    factory: async () => {
      const raw = await coinGeckoCoinsMarkets({
        ids: uniqueIds,
        vsCurrency: 'usd',
        priceChangePercentage: ['1h', '24h', '7d'],
      })
      const parsed = z.array(CoinGeckoMarketRowSchema).parse(raw)

      const out = new Map<string, BucketComponentMarketStats>()
      for (const row of parsed) {
        const stats: BucketComponentMarketStats = {
          priceUsd: toFiniteNumber(row.current_price),
          change24hUsd: toFiniteNumber(row.price_change_24h),
          change1hPct: toFiniteNumber(
            row.price_change_percentage_1h_in_currency,
          ),
          change24hPct: toFiniteNumber(
            row.price_change_percentage_24h_in_currency,
          ),
          change7dPct: toFiniteNumber(
            row.price_change_percentage_7d_in_currency,
          ),
        }

        if (
          stats.priceUsd === undefined &&
          stats.change24hUsd === undefined &&
          stats.change1hPct === undefined &&
          stats.change24hPct === undefined &&
          stats.change7dPct === undefined
        ) {
          continue
        }

        out.set(row.id, stats)
      }
      return out
    },
  })
}

export async function getBucketComponentMarketStatsByAssetId(
  assetIds: Array<string>,
): Promise<Map<string, BucketComponentMarketStats>> {
  const uniqueAssetIds = Array.from(
    new Set(assetIds.map((id) => id.trim()).filter(Boolean)),
  )
  if (uniqueAssetIds.length === 0) return new Map()

  const coinIdByAssetId = new Map<string, string>()
  for (const assetId of uniqueAssetIds) {
    const coinId = getCoinGeckoIdForAssetId(assetId)
    if (!coinId) continue
    coinIdByAssetId.set(assetId, coinId)
  }
  if (coinIdByAssetId.size === 0) return new Map()

  try {
    const statsByCoinId = await getStatsByCoinId(
      Array.from(coinIdByAssetId.values()),
    )
    const out = new Map<string, BucketComponentMarketStats>()
    for (const [assetId, coinId] of coinIdByAssetId) {
      const stats = statsByCoinId.get(coinId)
      if (!stats) continue
      out.set(assetId, stats)
    }
    return out
  } catch {
    // Best-effort enrichment: keep bucket APIs available if CoinGecko is down.
    return new Map()
  }
}
