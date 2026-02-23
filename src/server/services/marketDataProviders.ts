import { z } from 'zod'

import type { BenchmarkPoint } from '@/shared/domain/types'

import {
  getDbDataTokenUsdHourlySeries,
  getDbDataTokenUsdSeries,
} from '@/server/services/dbDataPrices'
import {
  getIntentTokenUsdHourlySeries,
  getIntentTokenUsdSeries,
} from '@/server/services/intentsPrices'
import {
  coinGeckoCoin,
  coinGeckoMarketChart,
} from '@/server/integrations/coingecko'
import { getOrSetCache } from '@/server/lib/cache'

const CoinGeckoMarketChartSchema = z.object({
  prices: z.array(z.tuple([z.number(), z.number()])),
})

const CoinGeckoMetaSchema = z.object({
  id: z.string().min(1),
  symbol: z.string().min(1),
  name: z.string().min(1),
})

const COINGECKO_SERIES_TTL_MS = 5 * 60 * 1000
const COINGECKO_META_TTL_MS = 24 * 60 * 60 * 1000

function parseCoinGeckoPoints(raw: unknown): Array<BenchmarkPoint> {
  const parsed = CoinGeckoMarketChartSchema.parse(raw)
  const points: Array<BenchmarkPoint> = parsed.prices.map(([ts, price]) => ({
    t: new Date(ts),
    valueUsd: price,
  }))
  points.sort((a, b) => a.t.getTime() - b.t.getTime())
  return points
}

export type MarketAssetMetadata = {
  id: string
  symbol: string
  name: string
  source: 'coingecko'
}

export interface MarketDataProvider {
  kind: 'coingecko' | 'appdb' | 'dbdata'
  getDailySeries: (args: {
    id: string
    days: number
  }) => Promise<Array<BenchmarkPoint>>
  getHourlySeries?: (args: {
    id: string
    days: number
  }) => Promise<Array<BenchmarkPoint>>
  getMetadata?: (id: string) => Promise<MarketAssetMetadata | undefined>
}

export async function getCoinGeckoMetadata(
  id: string,
): Promise<MarketAssetMetadata | undefined> {
  return await getOrSetCache({
    key: `coingecko:meta:${id}`,
    ttlMs: COINGECKO_META_TTL_MS,
    factory: async () => {
      const raw = await coinGeckoCoin({
        id,
        localization: false,
        tickers: false,
        marketData: false,
        communityData: false,
        developerData: false,
        sparkline: false,
      })
      const parsed = CoinGeckoMetaSchema.parse(raw)
      return {
        id: parsed.id,
        symbol: parsed.symbol.toUpperCase(),
        name: parsed.name,
        source: 'coingecko',
      }
    },
  })
}

export const coinGeckoProvider: MarketDataProvider = {
  kind: 'coingecko',
  async getHourlySeries(args: { id: string; days: number }) {
    return await getOrSetCache({
      key: `coingecko:series:${args.id}:${args.days}:usd:hourly`,
      ttlMs: COINGECKO_SERIES_TTL_MS,
      factory: async () => {
        const raw = await coinGeckoMarketChart({
          id: args.id,
          vsCurrency: 'usd',
          days: args.days,
          interval: 'hourly',
        })
        return parseCoinGeckoPoints(raw)
      },
    })
  },
  async getDailySeries(args: { id: string; days: number }) {
    return await getOrSetCache({
      key: `coingecko:series:${args.id}:${args.days}:usd:daily`,
      ttlMs: COINGECKO_SERIES_TTL_MS,
      factory: async () => {
        const raw = await coinGeckoMarketChart({
          id: args.id,
          vsCurrency: 'usd',
          days: args.days,
          interval: 'daily',
        })
        return parseCoinGeckoPoints(raw)
      },
    })
  },
  getMetadata: getCoinGeckoMetadata,
}

export const appDbTokenPriceProvider: MarketDataProvider = {
  kind: 'appdb',
  async getHourlySeries(args: { id: string; days: number }) {
    return await getIntentTokenUsdHourlySeries({
      tokenId: args.id,
      hours: Math.max(1, args.days) * 24,
      refresh: false,
    })
  },
  async getDailySeries(args: { id: string; days: number }) {
    return await getIntentTokenUsdSeries({
      tokenId: args.id,
      days: args.days,
      refresh: false,
    })
  },
}

export const dbDataTokenPriceProvider: MarketDataProvider = {
  kind: 'dbdata',
  async getHourlySeries(args: { id: string; days: number }) {
    return await getDbDataTokenUsdHourlySeries({
      tokenId: args.id,
      hours: Math.max(1, args.days) * 24,
    })
  },
  async getDailySeries(args: { id: string; days: number }) {
    return await getDbDataTokenUsdSeries({
      tokenId: args.id,
      days: args.days,
    })
  },
}
