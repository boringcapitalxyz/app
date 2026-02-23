import nodeProcess from 'node:process'

import type {
  BenchmarkPoint,
  BenchmarkSeries,
  Benchmarks,
  Bucket,
  BucketComponentSeries,
} from '@/shared/domain/types'
import { formatUtcHourKey, formatUtcYMD } from '@/shared/format'
import { DAY_MS, HOUR_MS } from '@/shared/time'
import { getOrSetCache } from '@/server/lib/cache'
import { isCoinGeckoRateLimitedError } from '@/server/integrations/coingecko'
import { stooqDaily } from '@/server/integrations/stooq'
import { getMockBenchmarks } from '@/server/mocks/portfolio'
import {
  readBenchmarkPricePoints,
  upsertBenchmarkPricePoints,
} from '@/server/services/benchmarkPricePoints'
import { getCoinGeckoIdForAssetId } from '@/server/services/assetIdToCoingecko'
import { upsertIntentTokenPricePoints } from '@/server/services/intentsPrices'
import {
  appDbTokenPriceProvider,
  coinGeckoProvider,
  dbDataTokenPriceProvider,
  getCoinGeckoMetadata,
} from '@/server/services/marketDataProviders'
import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import { isOneClickConfigured } from '@/server/utils/oneclick'

type SeriesInterval = 'day' | 'hour'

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

const COINGECKO_RATE_LIMIT_COOLDOWN_MS = 2 * 60 * 1000
const coinGeckoRateLimitedUntilByKey = new Map<string, number>()

export function clearMarketDataRateLimitStateForTests(): void {
  coinGeckoRateLimitedUntilByKey.clear()
}

function isLivePricesEnabled(): boolean {
  // In some SSR/dev bundlers, `process.env` can be shimmed. Use `node:process`
  // so runtime toggles behave consistently (and so local dev sees real prices).
  const disabled = nodeProcess.env.LIVE_PRICES_DISABLED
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

function bucketKey(d: Date, interval: SeriesInterval): string {
  return interval === 'hour' ? formatUtcHourKey(d) : formatUtcYMD(d)
}

function bucketKeyToDate(key: string, interval: SeriesInterval): Date {
  return interval === 'hour'
    ? new Date(`${key}:00:00Z`)
    : new Date(`${key}T00:00:00Z`)
}

function bucketClosePoints(
  points: Array<BenchmarkPoint>,
  interval: SeriesInterval,
): Array<BenchmarkPoint> {
  if (points.length === 0) return []

  const sorted = points.slice().sort((a, b) => a.t.getTime() - b.t.getTime())

  const byKey = new Map<string, BenchmarkPoint>()
  for (const p of sorted) {
    byKey.set(bucketKey(p.t, interval), p)
  }

  const keys = Array.from(byKey.keys()).sort()
  return keys.map((k) => {
    const p = byKey.get(k)
    if (!p) {
      throw new Error(`Missing bucket value for key: ${k}`)
    }
    return {
      t: bucketKeyToDate(k, interval),
      valueUsd: p.valueUsd,
    }
  })
}

function pointsToMap(
  points: Array<BenchmarkPoint>,
  interval: SeriesInterval,
): Map<string, BenchmarkPoint> {
  const m = new Map<string, BenchmarkPoint>()
  for (const p of points) {
    m.set(bucketKey(p.t, interval), p)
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
  interval: SeriesInterval,
): Array<BenchmarkPoint> {
  const byKey = pointsToMap(points, interval)
  const out: Array<BenchmarkPoint> = []
  for (const k of keys) {
    const p = byKey.get(k)
    if (p) out.push({ t: bucketKeyToDate(k, interval), valueUsd: p.valueUsd })
  }
  return out
}

function filterPointsToRecentDays(
  points: Array<BenchmarkPoint>,
  days: number,
): Array<BenchmarkPoint> {
  const sinceMs = Date.now() - Math.max(1, Math.trunc(days)) * DAY_MS
  return points.filter((p) => p.t.getTime() >= sinceMs)
}

function syntheticSeries(args: {
  id: string
  days: number
  interval: SeriesInterval
  base: number
  amplitude: number
}): Array<BenchmarkPoint> {
  const steps = args.interval === 'hour' ? args.days * 24 : args.days
  const stepMs = args.interval === 'hour' ? HOUR_MS : DAY_MS

  const now = Date.now()
  const endAligned = Math.floor(now / stepMs) * stepMs
  const out: Array<BenchmarkPoint> = []

  let seed = 0
  for (const ch of args.id) seed = (seed + ch.charCodeAt(0)) % 997

  for (let i = steps - 1; i >= 0; i--) {
    const t = new Date(endAligned - i * stepMs)
    const wave = Math.sin((i + seed) / 5) * args.amplitude
    out.push({ t, valueUsd: args.base + wave })
  }
  return out
}

function intervalStepMs(interval: SeriesInterval): number {
  return interval === 'hour' ? HOUR_MS : DAY_MS
}

function currentBucketStartMs(
  interval: SeriesInterval,
  nowMs: number = Date.now(),
): number {
  const stepMs = intervalStepMs(interval)
  return Math.floor(nowMs / stepMs) * stepMs
}

function isSeriesStale(
  points: Array<BenchmarkPoint>,
  interval: SeriesInterval,
): boolean {
  const latest = points.at(-1)
  if (!latest) return true
  return (
    currentBucketStartMs(interval, latest.t.getTime()) <
    currentBucketStartMs(interval)
  )
}

function resolveRefreshDays(args: {
  interval: SeriesInterval
  requestedDays: number
  points: Array<BenchmarkPoint>
}): number {
  const requestedDays = Math.max(1, Math.trunc(args.requestedDays))
  const latest = args.points.at(-1)
  if (!latest) return requestedDays

  const stepMs = intervalStepMs(args.interval)
  const latestBucketMs = currentBucketStartMs(args.interval, latest.t.getTime())
  const currentBucketMs = currentBucketStartMs(args.interval)
  if (latestBucketMs >= currentBucketMs) return 0

  const missingBuckets = Math.max(
    1,
    Math.ceil((currentBucketMs - latestBucketMs) / stepMs),
  )

  if (args.interval === 'hour') {
    const missingDays = Math.max(1, Math.ceil(missingBuckets / 24))
    return Math.max(1, Math.min(requestedDays, missingDays + 1))
  }

  return Math.max(1, Math.min(requestedDays, missingBuckets + 1))
}

function coingeckoCooldownKey(args: {
  scope: 'component' | 'benchmark'
  id: string
  interval: SeriesInterval
}): string {
  return `${args.scope}:${args.id}:${args.interval}`
}

function isCoinGeckoInCooldown(key: string): boolean {
  const expiresAt = coinGeckoRateLimitedUntilByKey.get(key)
  if (!expiresAt) return false
  if (expiresAt <= Date.now()) {
    coinGeckoRateLimitedUntilByKey.delete(key)
    return false
  }
  return true
}

function setCoinGeckoCooldown(key: string): void {
  coinGeckoRateLimitedUntilByKey.set(
    key,
    Date.now() + COINGECKO_RATE_LIMIT_COOLDOWN_MS,
  )
}

async function getCoinGeckoSeries(args: {
  coinId: string
  days: number
  interval: SeriesInterval
}): Promise<Array<BenchmarkPoint>> {
  const rawPoints =
    args.interval === 'hour'
      ? await coinGeckoProvider.getHourlySeries?.({
          id: args.coinId,
          days: args.days,
        })
      : await coinGeckoProvider.getDailySeries({
          id: args.coinId,
          days: args.days,
        })
  return bucketClosePoints(rawPoints ?? [], args.interval)
}

async function getAppDbTokenSeries(args: {
  assetId: string
  days: number
  interval: SeriesInterval
}): Promise<Array<BenchmarkPoint>> {
  const rawPoints =
    args.interval === 'hour'
      ? await appDbTokenPriceProvider.getHourlySeries?.({
          id: args.assetId,
          days: args.days,
        })
      : await appDbTokenPriceProvider.getDailySeries({
          id: args.assetId,
          days: args.days,
        })
  return bucketClosePoints(rawPoints ?? [], args.interval)
}

async function getDbDataTokenSeries(args: {
  assetId: string
  days: number
  interval: SeriesInterval
}): Promise<Array<BenchmarkPoint>> {
  const rawPoints =
    args.interval === 'hour'
      ? await dbDataTokenPriceProvider.getHourlySeries?.({
          id: args.assetId,
          days: args.days,
        })
      : await dbDataTokenPriceProvider.getDailySeries({
          id: args.assetId,
          days: args.days,
        })
  return bucketClosePoints(rawPoints ?? [], args.interval)
}

async function getComponentSeriesPoints(args: {
  assetId: string
  days: number
  interval: SeriesInterval
  useDbFallback: boolean
}): Promise<Array<BenchmarkPoint>> {
  const coinId = getCoinGeckoIdForAssetId(args.assetId)

  if (!isLivePricesEnabled()) {
    if (!coinId) return []
    const series = await getBenchmarkSeries({
      benchmarkId: coinId,
      days: args.days,
      interval: args.interval,
    })
    return series.points
  }

  const days = Math.max(1, Math.trunc(args.days))
  let appDbPoints: Array<BenchmarkPoint> = []
  if (args.useDbFallback) {
    try {
      appDbPoints = await getAppDbTokenSeries({
        assetId: args.assetId,
        days,
        interval: args.interval,
      })
    } catch {
      // Fall through. We'll still try refresh/fallback providers.
    }
  }

  let coingeckoError: unknown | undefined
  let shouldTryDbDataFallback = false
  let coinGeckoPoints: Array<BenchmarkPoint> = []

  if (coinId) {
    const refreshDays = resolveRefreshDays({
      interval: args.interval,
      requestedDays: days,
      points: appDbPoints,
    })

    if (refreshDays > 0) {
      const cooldownKey = coingeckoCooldownKey({
        scope: 'component',
        id: coinId,
        interval: args.interval,
      })
      if (!isCoinGeckoInCooldown(cooldownKey)) {
        try {
          coinGeckoPoints = await getCoinGeckoSeries({
            coinId,
            days: refreshDays,
            interval: args.interval,
          })
          if (coinGeckoPoints.length > 0) {
            try {
              await upsertIntentTokenPricePoints({
                tokenId: args.assetId,
                interval: args.interval === 'hour' ? '1h' : '1d',
                source: 'coingecko',
                points: coinGeckoPoints,
              })
            } catch {
              // Best-effort persistence only.
            }
          }
        } catch (err) {
          coingeckoError = err
          shouldTryDbDataFallback = isCoinGeckoRateLimitedError(err)
          if (shouldTryDbDataFallback) setCoinGeckoCooldown(cooldownKey)
          if (!args.useDbFallback) throw err
        }
      } else {
        // Skip repeated retries during short-term provider throttling.
        shouldTryDbDataFallback = true
      }
    }
  }

  if (args.useDbFallback) {
    if (coinGeckoPoints.length > 0) {
      try {
        const refreshedAppDbPoints = await getAppDbTokenSeries({
          assetId: args.assetId,
          days,
          interval: args.interval,
        })
        if (refreshedAppDbPoints.length > 0) return refreshedAppDbPoints
      } catch {
        // Fall back to in-memory CoinGecko points below.
      }
      return coinGeckoPoints
    }

    if (appDbPoints.length > 0) return appDbPoints
  } else if (coinGeckoPoints.length > 0) {
    return coinGeckoPoints
  }

  if (args.useDbFallback && shouldTryDbDataFallback) {
    try {
      const points = await getDbDataTokenSeries({
        assetId: args.assetId,
        days,
        interval: args.interval,
      })
      if (points.length > 0) return points
    } catch {
      // Fall through to 1Click fallback below.
    }
  }

  // Final fallback: if we have a live 1Click USD price but no historical
  // series, generate a flat series so bucket charts can render.
  if (isOneClickConfigured()) {
    try {
      const oneClickTokens = await getOneClickTokenList()
      const rec = oneClickTokens.find((t) => t.assetId === args.assetId)
      const price = rec?.price
      if (typeof price === 'number' && Number.isFinite(price) && price > 0) {
        return syntheticSeries({
          id: args.assetId,
          days: args.days,
          interval: args.interval,
          base: price,
          amplitude: 0,
        })
      }
    } catch {
      // Best-effort: keep old behavior if 1Click is unavailable.
    }
  }

  if (coingeckoError && !args.useDbFallback) throw coingeckoError
  if (!coinId && !args.useDbFallback) {
    throw new Error(`No CoinGecko mapping for assetId: ${args.assetId}`)
  }
  return []
}

export async function getBenchmarkSeries(args: {
  benchmarkId: string
  days: number
  interval?: SeriesInterval
}): Promise<BenchmarkSeries> {
  const benchmarkId = normalizeBenchmarkId(args.benchmarkId)
  const source = resolveBenchmarkSource(benchmarkId)
  const interval = args.interval ?? 'day'
  const days = Math.max(1, Math.trunc(args.days))

  if (!isLivePricesEnabled()) {
    const label = await resolveBenchmarkLabel(source)
    const base =
      source.syntheticBase ?? (source.coinId === 'bitcoin' ? 40_000 : 1_000)
    const amplitude = source.syntheticAmplitude ?? 100
    return {
      id: benchmarkId,
      label,
      points: syntheticSeries({
        id: source.coinId,
        days,
        interval,
        base,
        amplitude,
      }),
    }
  }

  const label = await resolveBenchmarkLabel(source)
  const since = new Date(Date.now() - days * intervalStepMs(interval))

  let dbPoints: Array<BenchmarkPoint> = []
  try {
    dbPoints = bucketClosePoints(
      await readBenchmarkPricePoints({
        benchmarkId,
        interval,
        since,
      }),
      interval,
    )
  } catch {
    // Keep request path resilient if APP DB is unavailable.
  }

  if (dbPoints.length > 0 && !isSeriesStale(dbPoints, interval)) {
    return {
      id: benchmarkId,
      label,
      points: dbPoints,
    }
  }

  const refreshDays = resolveRefreshDays({
    interval,
    requestedDays: days,
    points: dbPoints,
  })

  let upstreamPoints: Array<BenchmarkPoint> = []
  if (refreshDays > 0 && benchmarkId === 'sp500' && interval === 'day') {
    try {
      const raw = await stooqDaily({ symbol: '^spx' })
      const stooqPoints = bucketClosePoints(
        raw.map((bar) => ({ t: bar.t, valueUsd: bar.close })),
        interval,
      )
      upstreamPoints = filterPointsToRecentDays(stooqPoints, days)
      if (upstreamPoints.length > 0) {
        try {
          await upsertBenchmarkPricePoints({
            benchmarkId,
            interval,
            source: 'stooq',
            points: upstreamPoints,
          })
        } catch {
          // Ignore.
        }
      }
    } catch {
      // Fall back to CoinGecko for continuity if Stooq is unavailable.
    }
  }

  if (refreshDays > 0 && upstreamPoints.length === 0) {
    const cooldownKey = coingeckoCooldownKey({
      scope: 'benchmark',
      id: source.coinId,
      interval,
    })

    if (!isCoinGeckoInCooldown(cooldownKey)) {
      try {
        upstreamPoints = await getCoinGeckoSeries({
          coinId: source.coinId,
          days: refreshDays,
          interval,
        })
      } catch (err) {
        if (isCoinGeckoRateLimitedError(err)) {
          setCoinGeckoCooldown(cooldownKey)
        }
        if (dbPoints.length > 0) {
          return {
            id: benchmarkId,
            label,
            points: dbPoints,
          }
        }
        throw err
      }
    } else if (dbPoints.length > 0) {
      return {
        id: benchmarkId,
        label,
        points: dbPoints,
      }
    }

    if (upstreamPoints.length > 0) {
      // PRD requirement: persist benchmark series in Postgres for auditability
      // and future backfills. Best-effort: never block charting on a DB write.
      try {
        await upsertBenchmarkPricePoints({
          benchmarkId,
          interval,
          source: source.kind,
          points: upstreamPoints,
        })
      } catch {
        // Ignore.
      }
    }
  }

  if (upstreamPoints.length > 0) {
    try {
      const refreshedDbPoints = bucketClosePoints(
        await readBenchmarkPricePoints({
          benchmarkId,
          interval,
          since,
        }),
        interval,
      )
      if (refreshedDbPoints.length > 0) {
        return {
          id: benchmarkId,
          label,
          points: refreshedDbPoints,
        }
      }
    } catch {
      // Fall back to in-memory upstream points below.
    }

    return {
      id: benchmarkId,
      label,
      points: upstreamPoints,
    }
  }

  if (dbPoints.length > 0) {
    return {
      id: benchmarkId,
      label,
      points: dbPoints,
    }
  }

  return {
    id: benchmarkId,
    label,
    points: [],
  }
}

export async function getPortfolioBenchmarks(args?: {
  days?: number
  interval?: SeriesInterval
}): Promise<Benchmarks> {
  const days = Math.max(1, Math.min(365, Math.trunc(args?.days ?? 365)))
  const interval = args?.interval === 'hour' ? 'hour' : 'day'

  const [btc, sp500, gold] = await Promise.allSettled([
    getBenchmarkSeries({ benchmarkId: 'bitcoin', days, interval }),
    getBenchmarkSeries({ benchmarkId: 'sp500', days, interval }),
    getBenchmarkSeries({ benchmarkId: 'gold', days, interval }),
  ])

  const mock = getMockBenchmarks(days)

  return {
    btc: btc.status === 'fulfilled' ? btc.value.points : mock.btc,
    sp500: sp500.status === 'fulfilled' ? sp500.value.points : mock.sp500,
    gold: gold.status === 'fulfilled' ? gold.value.points : mock.gold,
  }
}

export async function getBucketSeries(args: {
  bucket: Bucket
  days: number
}): Promise<Array<BenchmarkPoint>> {
  const componentsKey = args.bucket.components
    .map((c) => `${c.assetId}:${c.weightBps}`)
    .join('|')

  return await getOrSetCache({
    key: `bucket:${args.bucket.id}:${args.days}:${componentsKey}`,
    ttlMs: 5 * 60 * 1000,
    factory: async () => {
      const interval: SeriesInterval = 'day'
      const useDbFallback = isLivePricesEnabled()

      const componentSeries = await Promise.all(
        args.bucket.components.map(async (component) => {
          const points = await getComponentSeriesPoints({
            assetId: component.assetId,
            days: args.days,
            interval,
            useDbFallback,
          })
          return { component, points }
        }),
      )

      const componentMaps = componentSeries.map((s) => ({
        ...s,
        byDay: pointsToMap(s.points, interval),
      }))

      const missing = componentMaps
        .filter((s) => s.byDay.size === 0)
        .map((s) => s.component.assetId)
      if (missing.length > 0) {
        throw new Error(
          `No price data for bucket components: ${missing.join(', ')}`,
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
          `No overlapping price data to compute bucket series. ${debug}`,
        )
      }

      const totalWeightBps = componentMaps.reduce(
        (sum, s) => sum + s.component.weightBps,
        0,
      )

      if (totalWeightBps <= 0) {
        throw new Error('Bucket has invalid weights')
      }

      const firstKey = commonKeys.at(0)
      if (!firstKey) return []

      const baseById = new Map<string, number>()
      for (const s of componentMaps) {
        const base = s.byDay.get(firstKey)?.valueUsd
        if (typeof base !== 'number' || !Number.isFinite(base) || base <= 0) {
          throw new Error(
            `Invalid base price for ${s.component.assetId} on ${firstKey}`,
          )
        }
        baseById.set(s.component.assetId, base)
      }

      const out: Array<BenchmarkPoint> = []
      for (const k of commonKeys) {
        let valueUsd = 0
        for (const s of componentMaps) {
          const p = s.byDay.get(k)
          if (!p) continue
          const base = baseById.get(s.component.assetId)
          if (base === undefined) continue
          valueUsd +=
            ((p.valueUsd / base) * s.component.weightBps) / totalWeightBps
        }
        out.push({ t: bucketKeyToDate(k, interval), valueUsd })
      }

      return out
    },
  })
}

export async function getBucketComparison(args: {
  bucket: Bucket
  days?: number
  interval?: SeriesInterval
}): Promise<{
  bucket: Array<BenchmarkPoint>
  componentSeries: Array<BucketComponentSeries>
  benchmarks: Array<BenchmarkSeries>
  days: number
  interval: SeriesInterval
}> {
  const days = args.days ?? 30
  const interval = args.interval ?? 'day'

  const useDbFallback = isLivePricesEnabled()

  if (args.bucket.components.length === 0) {
    throw new Error('Bucket has no components')
  }

  const rawComponentSeries = await Promise.all(
    args.bucket.components.map(async (component) => {
      const points = await getComponentSeriesPoints({
        assetId: component.assetId,
        days,
        interval,
        useDbFallback,
      })
      return { component, points }
    }),
  )

  const componentMaps = rawComponentSeries.map((s) => ({
    ...s,
    byKey: pointsToMap(s.points, interval),
  }))

  const missing = componentMaps
    .filter((s) => s.byKey.size === 0)
    .map((s) => s.component.assetId)
  if (missing.length > 0) {
    throw new Error(
      `No price data for bucket components: ${missing.join(', ')}`,
    )
  }

  const benchmarkSeries = await Promise.all(
    args.bucket.benchmarkIds.map((id) =>
      getBenchmarkSeries({ benchmarkId: id, days, interval }),
    ),
  )

  const orderedComponentByKey = componentMaps.map((s) => ({
    component: s.component,
    orderedByKey: Array.from(s.byKey.entries()).sort(([a], [b]) =>
      a.localeCompare(b),
    ),
  }))

  let latestComponentStartKey = orderedComponentByKey[0].orderedByKey[0][0]
  for (const s of orderedComponentByKey) {
    const startKey = s.orderedByKey[0][0]
    if (startKey > latestComponentStartKey) latestComponentStartKey = startKey
  }

  const alignedKeySet = new Set<string>()
  for (const s of orderedComponentByKey) {
    for (const [k] of s.orderedByKey) {
      if (k >= latestComponentStartKey) alignedKeySet.add(k)
    }
  }
  const alignedKeys = Array.from(alignedKeySet).sort()
  if (alignedKeys.length === 0) {
    throw new Error(`No overlapping timestamps between bucket components`)
  }

  const filledComponentSeries = orderedComponentByKey.map((s) => {
    const points: Array<BenchmarkPoint> = []
    let idx = 0
    let lastValueUsd: number | undefined

    for (const k of alignedKeys) {
      while (idx < s.orderedByKey.length && s.orderedByKey[idx][0] <= k) {
        lastValueUsd = s.orderedByKey[idx][1].valueUsd
        idx += 1
      }
      if (lastValueUsd === undefined) {
        throw new Error(
          `No price data for ${s.component.assetId} on or before ${k}`,
        )
      }
      points.push({ t: bucketKeyToDate(k, interval), valueUsd: lastValueUsd })
    }

    return { assetId: s.component.assetId, points }
  })

  const totalWeightBps = componentMaps.reduce(
    (sum, s) => sum + s.component.weightBps,
    0,
  )

  if (totalWeightBps <= 0) {
    throw new Error('Bucket has invalid weights')
  }

  const baseById = new Map<string, number>()
  for (const s of filledComponentSeries) {
    const base = s.points[0]?.valueUsd
    if (!Number.isFinite(base) || base <= 0) {
      throw new Error(`Invalid base price for ${s.assetId}`)
    }
    baseById.set(s.assetId, base)
  }

  const weightById = new Map(
    componentMaps.map(
      (s) => [s.component.assetId, s.component.weightBps] as const,
    ),
  )

  const bucket: Array<BenchmarkPoint> = alignedKeys.map((k, i) => {
    let valueUsd = 0
    for (const s of filledComponentSeries) {
      const base = baseById.get(s.assetId)
      if (!base) continue
      const w = weightById.get(s.assetId) ?? 0
      if (w <= 0) continue
      valueUsd += ((s.points[i].valueUsd / base) * w) / totalWeightBps
    }
    return { t: bucketKeyToDate(k, interval), valueUsd }
  })

  return {
    days,
    interval,
    bucket,
    componentSeries: filledComponentSeries,
    benchmarks: benchmarkSeries.map((s) => ({
      ...s,
      points: filterSeriesToKeys(s.points, alignedKeys, interval),
    })),
  }
}
