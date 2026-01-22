import type {
  Basket,
  BasketComponentSeries,
  BenchmarkPoint,
  BenchmarkSeries,
  Benchmarks,
} from '@/shared/domain/types'
import { isPikespeakDbConfigured } from '@/server/db/pikespeak'
import { getOrSetCache } from '@/server/lib/cache'
import { getMockBenchmarks } from '@/server/mocks/portfolio'
import {
  coinGeckoProvider,
  getCoinGeckoMetadata,
  pikespeakProvider,
} from '@/server/services/marketDataProviders'

const DAY_MS = 24 * 60 * 60 * 1000

const ASSET_ID_TO_COINGECKO_ID: Partial<Record<string, string>> = {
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

type BenchmarkSource = {
  kind: 'coingecko'
  coinId: string
  label?: string
  syntheticBase?: number
  syntheticAmplitude?: number
}

const BENCHMARK_COINGECKO_CONFIG: Partial<
  Record<
    string,
    {
      coinId: string
      label: string
      syntheticBase: number
      syntheticAmplitude: number
    }
  >
> = {
  bitcoin: {
    coinId: 'bitcoin',
    label: 'BTC',
    syntheticBase: 40_000,
    syntheticAmplitude: 100,
  },
  ethereum: {
    coinId: 'ethereum',
    label: 'ETH',
    syntheticBase: 1_000,
    syntheticAmplitude: 100,
  },
  sp500: {
    coinId: 'spdr-s-p-500-etf-ondo-tokenized-etf',
    label: 'S&P 500',
    syntheticBase: 5_000,
    syntheticAmplitude: 100,
  },
  gold: {
    coinId: 'tether-gold',
    label: 'Tether Gold',
    syntheticBase: 2_000,
    syntheticAmplitude: 50,
  },
}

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

  const config = BENCHMARK_COINGECKO_CONFIG[normalized]
  if (config) {
    return {
      kind: 'coingecko',
      coinId: config.coinId,
      label: config.label,
      syntheticBase: config.syntheticBase,
      syntheticAmplitude: config.syntheticAmplitude,
    }
  }

  return { kind: 'coingecko', coinId: normalized }
}

async function resolveBenchmarkLabel(source: BenchmarkSource): Promise<string> {
  if (source.label) return source.label
  if (!isLivePricesEnabled()) return source.coinId
  try {
    const meta = await getCoinGeckoMetadata(source.coinId)
    return meta?.symbol ?? source.coinId
  } catch {
    return source.coinId
  }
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

async function getComponentSeriesPoints(args: {
  assetId: string
  days: number
  useDbFallback: boolean
}): Promise<Array<BenchmarkPoint>> {
  const coinId = ASSET_ID_TO_COINGECKO_ID[args.assetId]

  if (!isLivePricesEnabled()) {
    if (!coinId) return []
    const series = await getBenchmarkSeries({
      benchmarkId: coinId,
      days: args.days,
    })
    return series.points
  }

  if (coinId) {
    try {
      const points = await coinGeckoProvider.getDailySeries({
        id: coinId,
        days: args.days,
      })
      if (points.length > 0 || !args.useDbFallback) return points
    } catch (err) {
      if (!args.useDbFallback) throw err
    }
  } else if (!args.useDbFallback) {
    throw new Error(`No CoinGecko mapping for assetId: ${args.assetId}`)
  }

  try {
    const points = await pikespeakProvider.getDailySeries({
      id: args.assetId,
      days: args.days,
    })
    if (points.length > 0) return points
  } catch {
    // Fall through to the empty points check below.
  }

  return []
}

export async function getBenchmarkSeries(args: {
  benchmarkId: string
  days: number
}): Promise<BenchmarkSeries> {
  const source = resolveBenchmarkSource(args.benchmarkId)
  const label = await resolveBenchmarkLabel(source)

  if (!isLivePricesEnabled()) {
    const base =
      source.syntheticBase ?? (source.coinId === 'bitcoin' ? 40_000 : 1_000)
    const amplitude = source.syntheticAmplitude ?? 100
    return {
      id: normalizeBenchmarkId(args.benchmarkId),
      label,
      points: syntheticSeries({
        id: source.coinId,
        days: args.days,
        base,
        amplitude,
      }),
    }
  }

  const points = await coinGeckoProvider.getDailySeries({
    id: source.coinId,
    days: args.days,
  })

  return {
    id: normalizeBenchmarkId(args.benchmarkId),
    label,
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
      const useDbFallback = isLivePricesEnabled() && isPikespeakDbConfigured()

      const componentSeries = await Promise.all(
        args.basket.components.map(async (component) => {
          const points = await getComponentSeriesPoints({
            assetId: component.assetId,
            days: args.days,
            useDbFallback,
          })
          return { component, points }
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

  const useDbFallback = isLivePricesEnabled() && isPikespeakDbConfigured()

  if (args.basket.components.length === 0) {
    throw new Error('Basket has no components')
  }

  const rawComponentSeries = await Promise.all(
    args.basket.components.map(async (component) => {
      const points = await getComponentSeriesPoints({
        assetId: component.assetId,
        days,
        useDbFallback,
      })
      return { component, points }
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
