import { createHash } from 'node:crypto'
import { z } from 'zod'

import { coinGeckoCoinsMarkets } from '@/server/integrations/coingecko'
import { getOrSetCache } from '@/server/lib/cache'
import { getCoinGeckoIdForAssetId } from '@/server/services/assetIdToCoingecko'
import { getLatestIntentTokenUsdPrices } from '@/server/services/intentsPrices'
import { getOneClickTokenList } from '@/server/services/oneclickTokens'

export type MarkPriceSource = 'coingecko' | 'oneclick' | 'db'

export type MarkPrice = {
  assetId: string
  priceUsd: number
  change1hPct?: number
  change24hPct?: number
  change7dPct?: number
  source: MarkPriceSource
}

export type MarkPriceSnapshot = {
  asOf: Date
  pricesByAssetId: Partial<Record<string, MarkPrice>>
}

const CoinGeckoMarketRowSchema = z.object({
  id: z.string().min(1),
  current_price: z.number().finite(),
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

const MARK_PRICE_SNAPSHOT_TTL_MS = 60_000

function toFinitePositiveNumber(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return undefined
  }

  return value
}

function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  return value
}

function normalizeAssetIds(assetIds: Array<string>): Array<string> {
  const unique = new Set(
    assetIds.map((assetId) => assetId.trim()).filter(Boolean),
  )
  return Array.from(unique).sort((a, b) => a.localeCompare(b))
}

function assetIdsHash(assetIds: Array<string>): string {
  return createHash('md5').update(assetIds.join('|')).digest('hex')
}

async function getCoinGeckoMarkPricesByAssetId(args: {
  assetIds: Array<string>
  includeChange: boolean
}): Promise<Map<string, MarkPrice>> {
  const coinIdByAssetId = new Map<string, string>()
  for (const assetId of args.assetIds) {
    const coinId = getCoinGeckoIdForAssetId(assetId)
    if (!coinId) continue
    coinIdByAssetId.set(assetId, coinId)
  }
  if (coinIdByAssetId.size === 0) return new Map()

  try {
    const rows = z.array(CoinGeckoMarketRowSchema).parse(
      await coinGeckoCoinsMarkets({
        ids: Array.from(new Set(coinIdByAssetId.values())),
        vsCurrency: 'usd',
        priceChangePercentage: args.includeChange ? ['1h', '24h', '7d'] : [],
      }),
    )

    const rowByCoinId = new Map(rows.map((row) => [row.id, row]))
    const out = new Map<string, MarkPrice>()

    for (const [assetId, coinId] of coinIdByAssetId.entries()) {
      const row = rowByCoinId.get(coinId)
      if (!row) continue

      const priceUsd = toFinitePositiveNumber(row.current_price)
      if (priceUsd === undefined) continue

      out.set(assetId, {
        assetId,
        priceUsd,
        change1hPct: args.includeChange
          ? toFiniteNumber(row.price_change_percentage_1h_in_currency)
          : undefined,
        change24hPct: args.includeChange
          ? toFiniteNumber(row.price_change_percentage_24h_in_currency)
          : undefined,
        change7dPct: args.includeChange
          ? toFiniteNumber(row.price_change_percentage_7d_in_currency)
          : undefined,
        source: 'coingecko',
      })
    }

    return out
  } catch {
    return new Map()
  }
}

async function getOneClickMarkPricesByAssetId(
  assetIds: Array<string>,
): Promise<Map<string, MarkPrice>> {
  try {
    const oneClickTokens = await getOneClickTokenList()
    const oneClickByAssetId = new Map(
      oneClickTokens.map((token) => [token.assetId, token]),
    )

    const out = new Map<string, MarkPrice>()
    for (const assetId of assetIds) {
      const token = oneClickByAssetId.get(assetId)
      if (!token) continue

      const priceUsd = toFinitePositiveNumber(token.price)
      if (priceUsd === undefined) continue

      out.set(assetId, {
        assetId,
        priceUsd,
        source: 'oneclick',
      })
    }

    return out
  } catch {
    return new Map()
  }
}

async function getDbMarkPricesByAssetId(
  assetIds: Array<string>,
): Promise<Map<string, MarkPrice>> {
  try {
    const latestPricesById = await getLatestIntentTokenUsdPrices({
      tokenIds: assetIds,
    })

    const out = new Map<string, MarkPrice>()
    for (const assetId of assetIds) {
      const priceUsd = toFinitePositiveNumber(latestPricesById.get(assetId))
      if (priceUsd === undefined) continue

      out.set(assetId, {
        assetId,
        priceUsd,
        source: 'db',
      })
    }

    return out
  } catch {
    return new Map()
  }
}

export async function getMarkPriceSnapshotByAssetId(args: {
  assetIds: Array<string>
  includeChange?: boolean
}): Promise<MarkPriceSnapshot> {
  const includeChange = args.includeChange ?? false
  const uniqueAssetIds = normalizeAssetIds(args.assetIds)
  if (uniqueAssetIds.length === 0) {
    return {
      asOf: new Date(),
      pricesByAssetId: {},
    }
  }

  return await getOrSetCache({
    key: `markpx:v1:${includeChange ? 'chg' : 'px'}:${assetIdsHash(uniqueAssetIds)}`,
    ttlMs: MARK_PRICE_SNAPSHOT_TTL_MS,
    factory: async () => {
      const asOf = new Date()
      const [
        coinGeckoPricesByAssetId,
        oneClickPricesByAssetId,
        dbPricesByAssetId,
      ] = await Promise.all([
        getCoinGeckoMarkPricesByAssetId({
          assetIds: uniqueAssetIds,
          includeChange,
        }),
        getOneClickMarkPricesByAssetId(uniqueAssetIds),
        getDbMarkPricesByAssetId(uniqueAssetIds),
      ])

      const pricesByAssetId: Record<string, MarkPrice> = {}
      for (const assetId of uniqueAssetIds) {
        const markPrice =
          coinGeckoPricesByAssetId.get(assetId) ??
          oneClickPricesByAssetId.get(assetId) ??
          dbPricesByAssetId.get(assetId)
        if (!markPrice) continue

        pricesByAssetId[assetId] = markPrice
      }

      return {
        asOf,
        pricesByAssetId,
      }
    },
  })
}
