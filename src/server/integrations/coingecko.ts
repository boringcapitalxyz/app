import { getServerEnv } from '../env'
import { HTTPError, fetchJson } from '../lib/http'

const DEFAULT_COINGECKO_BASE_URL = 'https://api.coingecko.com/api/v3'

function getCoinGeckoBaseUrl(): string {
  const env = getServerEnv()
  const configured = (env.COINGECKO_BASE_URL ?? DEFAULT_COINGECKO_BASE_URL)
    .replace(/\/$/, '')
    .trim()
  const isPro = configured.includes('pro-api.coingecko.com')
  // If COINGECKO_BASE_URL points at the pro API but no key is configured, fall back
  // to the public API to avoid noisy 401s and broken charts.
  if (isPro && !env.COINGECKO_PRO_API_KEY) return DEFAULT_COINGECKO_BASE_URL
  return configured
}

function getCoinGeckoHeaders(): HeadersInit {
  const env = getServerEnv()
  const headers: HeadersInit = { accept: 'application/json' }
  if (env.COINGECKO_PRO_API_KEY) {
    headers['x-cg-pro-api-key'] = env.COINGECKO_PRO_API_KEY
  }
  return headers
}

async function fetchCoinGecko<T>(url: URL, init?: RequestInit): Promise<T> {
  try {
    return await fetchJson<T>(url, init)
  } catch (err) {
    const base = getCoinGeckoBaseUrl()
    const isUsingPro = base.includes('pro-api.coingecko.com')
    const canRetry =
      isUsingPro &&
      err instanceof HTTPError &&
      (err.status === 401 || err.status === 403)
    if (!canRetry) throw err

    // Retry against the public API when pro auth fails (missing/invalid key).
    const fallbackUrl = new URL(url.toString())
    fallbackUrl.host = new URL(DEFAULT_COINGECKO_BASE_URL).host
    fallbackUrl.protocol = 'https:'
    fallbackUrl.pathname = new URL(DEFAULT_COINGECKO_BASE_URL).pathname
      .replace(/\/$/, '')
      .concat(url.pathname.replace(/^\/api\/v3/, ''))

    // Remove pro-only interval hints on retry; public API returns granular data by default.
    fallbackUrl.searchParams.delete('interval')

    const headers: HeadersInit = { accept: 'application/json' }
    return await fetchJson<T>(fallbackUrl, { ...init, headers })
  }
}

export function isCoinGeckoRateLimitedError(err: unknown): boolean {
  if (err instanceof HTTPError) return err.status === 429
  if (!(err instanceof Error)) return false
  return /\b429\b|too many requests|rate.?limit/i.test(err.message)
}

export async function coinGeckoSimplePrice(args: {
  ids: Array<string>
  vsCurrencies?: Array<string>
}): Promise<unknown> {
  const vsCurrencies = args.vsCurrencies ?? ['usd']
  const url = new URL(`${getCoinGeckoBaseUrl()}/simple/price`)
  url.searchParams.set('ids', args.ids.join(','))
  url.searchParams.set('vs_currencies', vsCurrencies.join(','))

  return fetchCoinGecko(url, {
    headers: getCoinGeckoHeaders(),
  })
}

export async function coinGeckoCoinsMarkets(args: {
  ids: Array<string>
  vsCurrency?: string
  priceChangePercentage?: Array<'1h' | '24h' | '7d'>
}): Promise<unknown> {
  const ids = Array.from(
    new Set(args.ids.map((id) => id.trim()).filter(Boolean)),
  )
  if (ids.length === 0) return []

  const url = new URL(`${getCoinGeckoBaseUrl()}/coins/markets`)
  url.searchParams.set('vs_currency', args.vsCurrency ?? 'usd')
  url.searchParams.set('ids', ids.join(','))
  url.searchParams.set('sparkline', 'false')
  if (args.priceChangePercentage?.length) {
    url.searchParams.set(
      'price_change_percentage',
      args.priceChangePercentage.join(','),
    )
  }

  return fetchCoinGecko(url, { headers: getCoinGeckoHeaders() })
}

export async function coinGeckoMarketChart(args: {
  id: string
  vsCurrency?: string
  days: number
  interval?: 'daily' | 'hourly' | 'minutely'
}): Promise<unknown> {
  const url = new URL(`${getCoinGeckoBaseUrl()}/coins/${args.id}/market_chart`)
  url.searchParams.set('vs_currency', args.vsCurrency ?? 'usd')
  url.searchParams.set('days', String(args.days))
  if (args.interval) {
    url.searchParams.set('interval', args.interval)
  }

  return fetchCoinGecko(url, { headers: getCoinGeckoHeaders() })
}

export async function coinGeckoCoin(args: {
  id: string
  localization?: boolean
  tickers?: boolean
  marketData?: boolean
  communityData?: boolean
  developerData?: boolean
  sparkline?: boolean
}): Promise<unknown> {
  const url = new URL(`${getCoinGeckoBaseUrl()}/coins/${args.id}`)
  url.searchParams.set('localization', String(args.localization ?? false))
  url.searchParams.set('tickers', String(args.tickers ?? false))
  url.searchParams.set('market_data', String(args.marketData ?? false))
  url.searchParams.set('community_data', String(args.communityData ?? false))
  url.searchParams.set('developer_data', String(args.developerData ?? false))
  url.searchParams.set('sparkline', String(args.sparkline ?? false))

  return fetchCoinGecko(url, { headers: getCoinGeckoHeaders() })
}
