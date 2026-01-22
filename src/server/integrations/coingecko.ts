import { getServerEnv } from '../env'
import { fetchJson } from '../lib/http'

function getCoinGeckoBaseUrl(): string {
  const env = getServerEnv()
  return (env.COINGECKO_BASE_URL ?? 'https://api.coingecko.com/api/v3').replace(
    /\/$/,
    '',
  )
}

function getCoinGeckoHeaders(): HeadersInit {
  const env = getServerEnv()
  const headers: HeadersInit = { accept: 'application/json' }
  if (env.COINGECKO_PRO_API_KEY) {
    headers['x-cg-pro-api-key'] = env.COINGECKO_PRO_API_KEY
  }
  return headers
}

export async function coinGeckoSimplePrice(args: {
  ids: Array<string>
  vsCurrencies?: Array<string>
}): Promise<unknown> {
  const vsCurrencies = args.vsCurrencies ?? ['usd']
  const url = new URL(`${getCoinGeckoBaseUrl()}/simple/price`)
  url.searchParams.set('ids', args.ids.join(','))
  url.searchParams.set('vs_currencies', vsCurrencies.join(','))

  return fetchJson(url, {
    headers: getCoinGeckoHeaders(),
  })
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

  return fetchJson(url, { headers: getCoinGeckoHeaders() })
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

  return fetchJson(url, { headers: getCoinGeckoHeaders() })
}
