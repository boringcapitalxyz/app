import { getServerEnv } from '../env'
import { fetchJson } from '../lib/http'

function getCoinGeckoBaseUrl(): string {
  const env = getServerEnv()
  return (
    env.COINGECKO_BASE_URL ?? 'https://pro-api.coingecko.com/api/v3'
  ).replace(/\/$/, '')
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
