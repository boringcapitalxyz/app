import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { loadDotenv } from '../db/env'

type OneClickToken = {
  assetId: string
  blockchain: string
  symbol: string
}

type CoinGeckoSearchCoin = {
  id: string
  name: string
  symbol: string
  market_cap_rank?: number | null
}

type CoinGeckoSearchResponse = {
  coins: Array<CoinGeckoSearchCoin>
}

type Confidence = 'high' | 'medium' | 'low'

function normalizeSymbol(value: string): string {
  return value.trim().toLowerCase()
}

function stableJson(value: unknown): string {
  return JSON.stringify(value, null, 2) + '\n'
}

function stripOptionalQuotes(value: string): string {
  const trimmed = value.trim()
  const isDoubleQuoted = trimmed.startsWith('"') && trimmed.endsWith('"')
  const isSingleQuoted = trimmed.startsWith("'") && trimmed.endsWith("'")
  if (isDoubleQuoted || isSingleQuoted) return trimmed.slice(1, -1)
  return trimmed
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function getCoinGeckoBaseUrl(): string {
  const base =
    process.env.COINGECKO_BASE_URL?.trim() || 'https://api.coingecko.com/api/v3'
  return base.replace(/\/$/, '')
}

function getCoinGeckoHeaders(): HeadersInit {
  const headers: HeadersInit = { accept: 'application/json' }
  const key = process.env.COINGECKO_PRO_API_KEY?.trim()
  if (key) headers['x-cg-pro-api-key'] = stripOptionalQuotes(key)
  return headers
}

function getOneClickBaseUrl(): string {
  const base = process.env.ONECLICK_BASE_URL?.trim()
  if (!base) {
    throw new Error('Missing `ONECLICK_BASE_URL` (set it in app/.env)')
  }
  return base.replace(/\/$/, '')
}

function getOneClickHeaders(): HeadersInit {
  const headers: HeadersInit = { accept: 'application/json' }
  const key = process.env.ONECLICK_API_KEY?.trim()
  if (key) headers.authorization = `Bearer ${stripOptionalQuotes(key)}`
  return headers
}

function rankKey(coin: CoinGeckoSearchCoin): number {
  const rank = coin.market_cap_rank
  return typeof rank === 'number' && Number.isFinite(rank) && rank > 0
    ? rank
    : Number.POSITIVE_INFINITY
}

function pickBestCoin(
  token: OneClickToken,
  coins: Array<CoinGeckoSearchCoin>,
): { picked: CoinGeckoSearchCoin | null; exact: Array<CoinGeckoSearchCoin> } {
  if (coins.length === 0) return { picked: null, exact: [] }

  const symbol = normalizeSymbol(token.symbol)
  const exact = coins.filter((c) => normalizeSymbol(c.symbol) === symbol)
  const pool = exact.length ? exact : coins

  const sorted = pool
    .slice()
    .sort((a, b) => rankKey(a) - rankKey(b) || a.id.localeCompare(b.id))

  return { picked: sorted[0] ?? null, exact }
}

function classifyConfidence(args: {
  picked: CoinGeckoSearchCoin | null
  exactMatches: Array<CoinGeckoSearchCoin>
}): { confidence: Confidence; reason: string; canGenerate: boolean } {
  const picked = args.picked
  if (!picked) {
    return {
      confidence: 'low',
      reason: 'no coingecko search results',
      canGenerate: false,
    }
  }

  if (args.exactMatches.length === 1) {
    const rank = picked.market_cap_rank
    const ranked = typeof rank === 'number' && Number.isFinite(rank) && rank > 0
    return {
      confidence: ranked ? 'high' : 'medium',
      reason: ranked
        ? 'single exact symbol match with market_cap_rank'
        : 'single exact symbol match but missing market_cap_rank',
      canGenerate: ranked,
    }
  }

  if (args.exactMatches.length > 1) {
    return {
      confidence: 'low',
      reason: `multiple exact symbol matches (${args.exactMatches.length})`,
      canGenerate: false,
    }
  }

  return {
    confidence: 'low',
    reason: 'no exact symbol match',
    canGenerate: false,
  }
}

async function fetchOneClickTokens(): Promise<Array<OneClickToken>> {
  const url = `${getOneClickBaseUrl()}/v0/tokens`
  const res = await fetch(url, { headers: getOneClickHeaders() })
  if (!res.ok) {
    throw new Error(`1Click /v0/tokens failed (${res.status})`)
  }
  const json = (await res.json()) as unknown
  if (!Array.isArray(json)) throw new Error('Unexpected /v0/tokens response')

  const out: Array<OneClickToken> = []
  for (const item of json) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const assetId = typeof rec.assetId === 'string' ? rec.assetId : ''
    const blockchain = typeof rec.blockchain === 'string' ? rec.blockchain : ''
    const symbol = typeof rec.symbol === 'string' ? rec.symbol : ''
    if (!assetId || !blockchain || !symbol) continue
    out.push({ assetId, blockchain, symbol })
  }
  return out
}

async function searchCoinGecko(
  query: string,
): Promise<Array<CoinGeckoSearchCoin>> {
  const url = new URL(`${getCoinGeckoBaseUrl()}/search`)
  url.searchParams.set('query', query)

  const res = await fetch(url, { headers: getCoinGeckoHeaders() })
  if (!res.ok) {
    throw new Error(
      `CoinGecko /search failed (${res.status}) for query=${query}`,
    )
  }
  const json = (await res.json()) as CoinGeckoSearchResponse
  return Array.isArray(json.coins) ? json.coins : []
}

function formatGeneratedTs(args: {
  generatedAtIso: string
  map: Record<string, string>
}): string {
  const entries = Object.entries(args.map).sort(([a], [b]) =>
    a.localeCompare(b),
  )
  const lines = entries.map(
    ([assetId, coinId]) =>
      `  ${JSON.stringify(assetId)}: ${JSON.stringify(coinId)},`,
  )

  return [
    `// Generated by scripts/market/sync-oneclick-coingecko-ids.ts at ${args.generatedAtIso}`,
    '',
    'export const ASSET_ID_TO_COINGECKO_ID_GENERATED: Record<string, string> = {',
    ...lines,
    '}',
    '',
  ].join('\n')
}

loadDotenv()

const argv = new Set(process.argv.slice(2))
const force = argv.has('--force')
const max = (() => {
  const raw = process.argv.find((a) => a.startsWith('--max='))
  if (!raw) return null
  const n = Number.parseInt(raw.slice('--max='.length), 10)
  return Number.isFinite(n) && n > 0 ? n : null
})()

const sleepMs = (() => {
  const raw = process.argv.find((a) => a.startsWith('--sleep-ms='))
  if (!raw) return 0
  const n = Number.parseInt(raw.slice('--sleep-ms='.length), 10)
  return Number.isFinite(n) && n > 0 ? n : 0
})()

const reportPath = path.resolve(
  process.cwd(),
  'tmp/oneclick-coingecko-map.report.json',
)
const generatedTsPath = path.resolve(
  process.cwd(),
  'src/server/services/assetIdToCoingecko.generated.ts',
)

if (force && fs.existsSync(reportPath)) {
  fs.rmSync(reportPath)
}

const tokens = (await fetchOneClickTokens()).sort((a, b) =>
  a.assetId.localeCompare(b.assetId),
)
const limit = max ? Math.min(max, tokens.length) : tokens.length

const results: Array<{
  assetId: string
  blockchain: string
  symbol: string
  query: string
  confidence: Confidence
  reason: string
  picked: CoinGeckoSearchCoin | null
  exactMatches: number
  candidates: Array<CoinGeckoSearchCoin>
}> = []

const generatedMap: Record<string, string> = {}
const searchCache = new Map<string, Array<CoinGeckoSearchCoin>>()

for (const [idx, token] of tokens.slice(0, limit).entries()) {
  const query = token.symbol
  try {
    let coins = searchCache.get(query)
    if (!coins) {
      coins = await searchCoinGecko(query)
      searchCache.set(query, coins)
    }

    const { picked, exact } = pickBestCoin(token, coins)
    const { confidence, reason, canGenerate } = classifyConfidence({
      picked,
      exactMatches: exact,
    })

    if (canGenerate && picked) {
      generatedMap[token.assetId] = picked.id
    }

    results.push({
      assetId: token.assetId,
      blockchain: token.blockchain,
      symbol: token.symbol,
      query,
      confidence,
      reason,
      picked,
      exactMatches: exact.length,
      candidates: coins.slice(0, 10),
    })

    if ((idx + 1) % 100 === 0) {
      console.log(`[${idx + 1}/${limit}] processed`)
    }

    if (sleepMs) await sleep(sleepMs)
  } catch (err) {
    console.error(
      `[${idx + 1}/${limit}] failed ${token.symbol} ${token.blockchain} ${token.assetId}`,
      err,
    )
    results.push({
      assetId: token.assetId,
      blockchain: token.blockchain,
      symbol: token.symbol,
      query,
      confidence: 'low',
      reason: err instanceof Error ? err.message : String(err),
      picked: null,
      exactMatches: 0,
      candidates: [],
    })
  }
}

const generatedAtIso = new Date().toISOString()

fs.mkdirSync(path.dirname(reportPath), { recursive: true })
fs.writeFileSync(
  reportPath,
  stableJson({
    generatedAtIso,
    totalTokens: tokens.length,
    processed: limit,
    generatedEntries: Object.keys(generatedMap).length,
    checksum: crypto
      .createHash('sha256')
      .update(stableJson(generatedMap))
      .digest('hex'),
    results,
  }),
)

fs.writeFileSync(
  generatedTsPath,
  formatGeneratedTs({ generatedAtIso, map: generatedMap }),
)

console.log(`Wrote ${Object.keys(generatedMap).length} mapping entries`)
console.log(`Generated: ${path.relative(process.cwd(), generatedTsPath)}`)
console.log(`Report: ${path.relative(process.cwd(), reportPath)}`)
