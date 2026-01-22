import { z } from 'zod'

import type {
  Basket,
  BasketComponentSeries,
  BenchmarkPoint,
  BenchmarkSeries,
  Benchmarks,
} from '@/shared/domain/types'
import { isPikespeakDbConfigured } from '@/server/db/pikespeak'
import { coinGeckoMarketChart } from '@/server/integrations/coingecko'
import { stooqDaily } from '@/server/integrations/stooq'
import { getOrSetCache } from '@/server/lib/cache'
import { getMockBenchmarks } from '@/server/mocks/portfolio'
import { getIntentTokenUsdSeries } from '@/server/services/intentsPrices'

const DAY_MS = 24 * 60 * 60 * 1000

const CoinGeckoMarketChartSchema = z.object({
  prices: z.array(z.tuple([z.number(), z.number()])),
})

const ASSET_ID_TO_COINGECKO_ID: Record<string, string> = {
  // nep141 tokens
  'nep141:btc.omft.near': 'bitcoin',
  'nep141:eth.omft.near': 'ethereum',
  'nep141:wrap.near': 'near',
  'nep141:token.sweat': 'sweat-economy',
  'nep141:aurora': 'aurora-near',
  'nep141:zec.omft.near': 'zcash',
  'nep141:sol.omft.near': 'solana',
  'nep141:xrp.omft.near': 'ripple',
  'nep141:aptos.omft.near': 'aptos',
  'nep141:arb-0x912ce59144191c1204e64559fe8253a0e49e6548.omft.near': 'arbitrum',
  'nep141:tron.omft.near': 'tron',
  'nep141:pol.omft.near': 'matic-network',
  'nep141:doge.omft.near': 'dogecoin',
  'nep141:eth-0x6982508145454ce325ddbe47a25d4ec3d2311933.omft.near': 'pepe',
  'nep141:token.rhealab.near': 'rhea-2',
  'nep141:token.0xshitzu.near': 'shitzu',
  'nep141:blackdragon.tkn.near': 'black-dragon',
  // nep245 multi-tokens
  'nep245:v2_1.omni.hot.tg:10_vlaist9kfugkpw5cd3vssynybo7': 'optimism',
  'nep245:v2_1.omni.hot.tg:1100_111bzqbb5v7ahlypmdws8ujgqv24kaapxtwyvwu2kxbbfqu6nxrcz':
    'stellar',
  'nep245:v2_1.omni.hot.tg:43114_11111111111111111111': 'avalanche-2',
}

type BenchmarkSource =
  | { kind: 'coingecko'; coinId: string; label: string }
  | { kind: 'stooq'; symbol: string; label: string }

function isLivePricesEnabled(): boolean {
  if (import.meta.env.MODE === 'e2e') return false
  const disabled = process.env.LIVE_PRICES_DISABLED
  if (!disabled) return true
  return (
    disabled === '0' ||
    disabled.toLowerCase() === 'false' ||
    disabled.toLowerCase() === 'no'
  )
}

function normalizeBenchmarkId(id: string): string {
  if (id === 'btc') return 'bitcoin'
  return id
}

function resolveBenchmarkSource(id: string): BenchmarkSource {
  const normalized = normalizeBenchmarkId(id)

  if (normalized === 'sp500') {
    return { kind: 'stooq', symbol: '^spx', label: 'S&P 500' }
  }

  if (normalized === 'gold') {
    return { kind: 'stooq', symbol: 'xauusd', label: 'Gold (XAU/USD)' }
  }

  if (normalized === 'bitcoin')
    return { kind: 'coingecko', coinId: 'bitcoin', label: 'BTC' }
  if (normalized === 'ethereum')
    return { kind: 'coingecko', coinId: 'ethereum', label: 'ETH' }

  return { kind: 'coingecko', coinId: normalized, label: normalized }
}

function dayKey(d: Date): string {
  return d.toISOString().slice(0, 10)
}

function pointsToMap(
  points: Array<BenchmarkPoint>,
): Map<string, BenchmarkPoint> {
  const m = new Map<string, BenchmarkPoint>()
  for (const p of points) {
    m.set(dayKey(p.t), p)
  }
  return m
}

function intersectKeys(keySets: Array<Iterable<string>>): Array<string> {
  const sets = keySets.map((it) => new Set(it))
  const first = sets.at(0)
  if (!first) return []
  const rest = sets.slice(1)

  const out: Array<string> = []
  for (const k of first) {
    if (rest.every((s) => s.has(k))) out.push(k)
  }
  out.sort()
  return out
}

function filterSeriesToKeys(
  points: Array<BenchmarkPoint>,
  keys: Array<string>,
): Array<BenchmarkPoint> {
  const byKey = pointsToMap(points)
  const out: Array<BenchmarkPoint> = []
  for (const k of keys) {
    const p = byKey.get(k)
    if (p) out.push(p)
  }
  return out
}

function syntheticSeries(args: {
  id: string
  days: number
  base: number
  amplitude: number
}): Array<BenchmarkPoint> {
  const now = Date.now()
  const out: Array<BenchmarkPoint> = []

  let seed = 0
  for (const ch of args.id) seed = (seed + ch.charCodeAt(0)) % 997

  for (let i = args.days - 1; i >= 0; i--) {
    const t = new Date(now - i * DAY_MS)
    const wave = Math.sin((i + seed) / 5) * args.amplitude
    out.push({ t, valueUsd: args.base + wave })
  }
  return out
}

export async function getBenchmarkSeries(args: {
  benchmarkId: string
  days: number
}): Promise<BenchmarkSeries> {
  const source = resolveBenchmarkSource(args.benchmarkId)

  if (!isLivePricesEnabled()) {
    const base =
      source.kind === 'stooq'
        ? source.symbol === '^spx'
          ? 5000
          : 2000
        : source.coinId === 'bitcoin'
          ? 40000
          : 1000
    const amplitude =
      source.kind === 'stooq' ? (source.symbol === '^spx' ? 100 : 50) : 100
    return {
      id: normalizeBenchmarkId(args.benchmarkId),
      label: source.label,
      points: syntheticSeries({
        id: source.kind === 'stooq' ? source.symbol : source.coinId,
        days: args.days,
        base,
        amplitude,
      }),
    }
  }

  const points = await getOrSetCache({
    key: `benchmark:${source.kind}:${source.kind === 'coingecko' ? source.coinId : source.symbol}:${
      args.days
    }`,
    ttlMs: 5 * 60 * 1000,
    factory: async () => {
      if (source.kind === 'coingecko') {
        const raw = await coinGeckoMarketChart({
          id: source.coinId,
          vsCurrency: 'usd',
          days: args.days,
          interval: 'daily',
        })

        const parsed = CoinGeckoMarketChartSchema.parse(raw)
        const pricePoints: Array<BenchmarkPoint> = parsed.prices.map(
          ([ts, price]) => ({
            t: new Date(ts),
            valueUsd: price,
          }),
        )
        pricePoints.sort((a, b) => a.t.getTime() - b.t.getTime())
        return pricePoints
      }

      const bars = await stooqDaily({ symbol: source.symbol })
      const cutoff = Date.now() - args.days * DAY_MS
      const pricePoints: Array<BenchmarkPoint> = bars
        .filter((b) => b.t.getTime() >= cutoff)
        .map((b) => ({ t: b.t, valueUsd: b.close }))
      pricePoints.sort((a, b) => a.t.getTime() - b.t.getTime())
      return pricePoints
    },
  })

  return {
    id: normalizeBenchmarkId(args.benchmarkId),
    label: source.label,
    points,
  }
}

export async function getPortfolioBenchmarks(args?: {
  days?: number
}): Promise<Benchmarks> {
  const days = args?.days ?? 30

  const [btc, sp500, gold] = await Promise.allSettled([
    getBenchmarkSeries({ benchmarkId: 'bitcoin', days }),
    getBenchmarkSeries({ benchmarkId: 'sp500', days }),
    getBenchmarkSeries({ benchmarkId: 'gold', days }),
  ])

  const mock = getMockBenchmarks()

  return {
    btc: btc.status === 'fulfilled' ? btc.value.points : mock.btc,
    sp500: sp500.status === 'fulfilled' ? sp500.value.points : mock.sp500,
    gold: gold.status === 'fulfilled' ? gold.value.points : mock.gold,
  }
}

export async function getBasketSeries(args: {
  basket: Basket
  days: number
}): Promise<Array<BenchmarkPoint>> {
  const componentsKey = args.basket.components
    .map((c) => `${c.assetId}:${c.weightBps}`)
    .join('|')

  return await getOrSetCache({
    key: `basket:${args.basket.id}:${args.days}:${componentsKey}`,
    ttlMs: 5 * 60 * 1000,
    factory: async () => {
      const useDbPrices = isLivePricesEnabled() && isPikespeakDbConfigured()

      const componentSeries = await Promise.all(
        args.basket.components.map(async (component) => {
          if (useDbPrices) {
            try {
              const points = await getIntentTokenUsdSeries({
                tokenId: component.assetId,
                days: args.days,
              })
              if (points.length > 0) return { component, points }
            } catch {
              // Fall through to CoinGecko below.
            }
          }

          const coinId = ASSET_ID_TO_COINGECKO_ID[component.assetId]
          if (!coinId) {
            if (useDbPrices) return { component, points: [] }
            throw new Error(
              `No CoinGecko mapping for assetId: ${component.assetId}`,
            )
          }

          const series = await getBenchmarkSeries({
            benchmarkId: coinId,
            days: args.days,
          })
          return { component, points: series.points }
        }),
      )

      const componentMaps = componentSeries.map((s) => ({
        ...s,
        byDay: pointsToMap(s.points),
      }))

      const missing = componentMaps
        .filter((s) => s.byDay.size === 0)
        .map((s) => s.component.assetId)
      if (missing.length > 0) {
        throw new Error(
          `No price data for basket components: ${missing.join(', ')}`,
        )
      }

      const commonKeys = intersectKeys(componentMaps.map((s) => s.byDay.keys()))
      if (commonKeys.length === 0) {
        const debug = componentMaps
          .map(
            (s) =>
              `${s.component.assetId}(${s.byDay.size}d:${Array.from(s.byDay.keys()).at(0) ?? 'n/a'}..${Array.from(s.byDay.keys()).at(-1) ?? 'n/a'})`,
          )
          .join(', ')
        throw new Error(
          `No overlapping price data to compute basket series. ${debug}`,
        )
      }

      const totalWeightBps = componentMaps.reduce(
        (sum, s) => sum + s.component.weightBps,
        0,
      )

      const out: Array<BenchmarkPoint> = []
      for (const k of commonKeys) {
        let valueUsd = 0
        for (const s of componentMaps) {
          const p = s.byDay.get(k)
          if (!p) continue
          valueUsd += (p.valueUsd * s.component.weightBps) / totalWeightBps
        }
        out.push({ t: new Date(`${k}T00:00:00Z`), valueUsd })
      }

      return out
    },
  })
}

export async function getBasketComparison(args: {
  basket: Basket
  days?: number
}): Promise<{
  basket: Array<BenchmarkPoint>
  componentSeries: Array<BasketComponentSeries>
  benchmarks: Array<BenchmarkSeries>
  days: number
}> {
  const days = args.days ?? 30

  const useDbPrices = isLivePricesEnabled() && isPikespeakDbConfigured()

  if (args.basket.components.length === 0) {
    throw new Error('Basket has no components')
  }

  const rawComponentSeries = await Promise.all(
    args.basket.components.map(async (component) => {
      if (useDbPrices) {
        try {
          const points = await getIntentTokenUsdSeries({
            tokenId: component.assetId,
            days,
          })
          if (points.length > 0) return { component, points }
        } catch {
          // Fall through to CoinGecko below.
        }
      }

      const coinId = ASSET_ID_TO_COINGECKO_ID[component.assetId]
      if (!coinId) {
        if (useDbPrices) return { component, points: [] }
        throw new Error(
          `No CoinGecko mapping for assetId: ${component.assetId}`,
        )
      }

      const series = await getBenchmarkSeries({ benchmarkId: coinId, days })
      return { component, points: series.points }
    }),
  )

  const componentMaps = rawComponentSeries.map((s) => ({
    ...s,
    byDay: pointsToMap(s.points),
  }))

  const missing = componentMaps
    .filter((s) => s.byDay.size === 0)
    .map((s) => s.component.assetId)
  if (missing.length > 0) {
    throw new Error(
      `No price data for basket components: ${missing.join(', ')}`,
    )
  }

  const benchmarkSeries = await Promise.all(
    args.basket.benchmarkIds.map((id) =>
      getBenchmarkSeries({ benchmarkId: id, days }),
    ),
  )

  const benchmarkCommonKeys = intersectKeys(
    benchmarkSeries.map((s) => pointsToMap(s.points).keys()),
  )
  if (benchmarkCommonKeys.length === 0) {
    throw new Error('No overlapping timestamps between benchmarks')
  }

  const orderedComponentByDay = componentMaps.map((s) => ({
    component: s.component,
    orderedByDay: Array.from(s.byDay.entries()).sort(([a], [b]) =>
      a.localeCompare(b),
    ),
  }))

  let latestComponentStartKey = orderedComponentByDay[0].orderedByDay[0][0]
  for (const s of orderedComponentByDay) {
    const startKey = s.orderedByDay[0][0]
    if (startKey > latestComponentStartKey) latestComponentStartKey = startKey
  }

  const alignedKeys = benchmarkCommonKeys.filter(
    (k) => k >= latestComponentStartKey,
  )
  if (alignedKeys.length === 0) {
    throw new Error(
      `No overlapping timestamps between basket components and benchmarks`,
    )
  }

  const filledComponentSeries = orderedComponentByDay.map((s) => {
    const points: Array<BenchmarkPoint> = []
    let idx = 0
    let lastValueUsd: number | undefined

    for (const k of alignedKeys) {
      while (idx < s.orderedByDay.length && s.orderedByDay[idx][0] <= k) {
        lastValueUsd = s.orderedByDay[idx][1].valueUsd
        idx += 1
      }
      if (lastValueUsd === undefined) {
        throw new Error(
          `No price data for ${s.component.assetId} on or before ${k}`,
        )
      }
      points.push({ t: new Date(`${k}T00:00:00Z`), valueUsd: lastValueUsd })
    }

    return { assetId: s.component.assetId, points }
  })

  const totalWeightBps = componentMaps.reduce(
    (sum, s) => sum + s.component.weightBps,
    0,
  )

  if (totalWeightBps <= 0) {
    throw new Error('Basket has invalid weights')
  }

  const basket: Array<BenchmarkPoint> = alignedKeys.map((k, i) => {
    let valueUsd = 0
    for (let j = 0; j < filledComponentSeries.length; j++) {
      valueUsd +=
        (filledComponentSeries[j].points[i].valueUsd *
          componentMaps[j].component.weightBps) /
        totalWeightBps
    }
    return { t: new Date(`${k}T00:00:00Z`), valueUsd }
  })

  return {
    days,
    basket,
    componentSeries: filledComponentSeries,
    benchmarks: benchmarkSeries.map((s) => ({
      ...s,
      points: filterSeriesToKeys(s.points, alignedKeys),
    })),
  }
}
