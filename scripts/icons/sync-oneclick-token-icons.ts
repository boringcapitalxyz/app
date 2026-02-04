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
  thumb?: string
  large?: string
}

type CoinGeckoSearchResponse = {
  coins: Array<CoinGeckoSearchCoin>
}

function normalizeSymbol(value: string): string {
  return value.trim().toLowerCase()
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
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

function pickBestCoin(
  token: OneClickToken,
  coins: Array<CoinGeckoSearchCoin>,
): CoinGeckoSearchCoin | null {
  if (coins.length === 0) return null

  const symbol = normalizeSymbol(token.symbol)
  const exact = coins.filter((c) => normalizeSymbol(c.symbol) === symbol)
  const list = exact.length ? exact : coins

  const ranked = list
    .filter((c) => typeof c.market_cap_rank === 'number' && c.market_cap_rank)
    .sort((a, b) => (a.market_cap_rank ?? 0) - (b.market_cap_rank ?? 0))

  return ranked.at(0) ?? list.at(0) ?? null
}

function slugifyForCryptologos(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '')
}

function getImageExtFromUrl(url: string): string {
  const pathname = new URL(url).pathname
  const ext = path.extname(pathname).toLowerCase()
  const allowed = new Set(['.svg', '.png', '.jpg', '.jpeg', '.webp'])
  return allowed.has(ext) ? ext : '.png'
}

function tokenIconBasename(assetId: string): string {
  return encodeURIComponent(assetId)
}

function findExistingTokenIcon(assetId: string): string | null {
  const base = tokenIconBasename(assetId)
  const dir = path.resolve(process.cwd(), 'public/static/icons/tokens')
  const candidates = ['.svg', '.png', '.jpg', '.jpeg', '.webp'].map((ext) =>
    path.join(dir, `${base}${ext}`),
  )
  const filePath = candidates.find((p) => fs.existsSync(p)) ?? null
  return filePath ? `/static/icons/tokens/${path.basename(filePath)}` : null
}

function deleteExistingTokenIcons(
  assetId: string,
  keepFilePath?: string,
): void {
  const base = tokenIconBasename(assetId)
  const dir = path.resolve(process.cwd(), 'public/static/icons/tokens')
  const candidates = ['.svg', '.png', '.jpg', '.jpeg', '.webp'].map((ext) =>
    path.join(dir, `${base}${ext}`),
  )
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue
    if (
      keepFilePath &&
      path.resolve(candidate) === path.resolve(keepFilePath)
    ) {
      continue
    }
    fs.rmSync(candidate)
  }
}

function cryptologosKeysFromCoin(coin: CoinGeckoSearchCoin): Array<string> {
  const symbol = normalizeSymbol(coin.symbol)
  const candidates = new Set<string>()

  const fromName = slugifyForCryptologos(coin.name)
  if (fromName) candidates.add(`${fromName}-${symbol}`)

  const fromId = slugifyForCryptologos(coin.id)
  if (fromId) candidates.add(`${fromId}-${symbol}`)

  if (symbol === 'bnb') candidates.add('binance-coin-bnb')
  if (symbol === 'op') candidates.add('optimism-ethereum-op')
  if (symbol === 'arb') candidates.add('arbitrum-arb')
  if (symbol === 'matic') candidates.add('polygon-matic')

  return Array.from(candidates)
}

async function downloadFile(url: string, destPath: string): Promise<void> {
  const res = await fetch(url, {
    headers: {
      accept: '*/*',
      'user-agent': 'basket-icons-sync/1.0',
    },
  })
  if (!res.ok) {
    throw new Error(`Download failed (${res.status}) for ${url}`)
  }
  const buf = Buffer.from(await res.arrayBuffer())
  fs.mkdirSync(path.dirname(destPath), { recursive: true })
  fs.writeFileSync(destPath, buf)
}

function tokenIconPath(
  assetId: string,
  ext: string,
): { urlPath: string; filePath: string } {
  const file = `${tokenIconBasename(assetId)}${ext}`
  return {
    urlPath: `/static/icons/tokens/${file}`,
    filePath: path.resolve(process.cwd(), 'public/static/icons/tokens', file),
  }
}

function formatTokenIconsTs(args: {
  generatedAtIso: string
  iconByAssetId: Record<string, string>
}): string {
  const entries = Object.entries(args.iconByAssetId).sort(([a], [b]) =>
    a.localeCompare(b),
  )
  const lines = entries.map(
    ([assetId, icon]) =>
      `  ${JSON.stringify(assetId)}: ${JSON.stringify(icon)},`,
  )

  return [
    `// Generated by scripts/icons/sync-oneclick-token-icons.ts at ${args.generatedAtIso}`,
    '',
    'export const TOKEN_ICON_BY_ASSET_ID: Record<string, string> = {',
    ...lines,
    '}',
    '',
    'export function getTokenIconSrc(assetId: string): string | undefined {',
    '  return TOKEN_ICON_BY_ASSET_ID[assetId]',
    '}',
    '',
  ].join('\n')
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

loadDotenv()

const args = new Set(process.argv.slice(2))
const force = args.has('--force')
const max = (() => {
  const raw = process.argv.find((a) => a.startsWith('--max='))
  if (!raw) return null
  const n = Number.parseInt(raw.slice('--max='.length), 10)
  return Number.isFinite(n) && n > 0 ? n : null
})()

const delayMs = (() => {
  const raw = process.argv.find((a) => a.startsWith('--delayMs='))
  if (!raw) return 250
  const n = Number.parseInt(raw.slice('--delayMs='.length), 10)
  return Number.isFinite(n) && n >= 0 ? n : 250
})()

const tokens = await fetchOneClickTokens()
tokens.sort((a, b) =>
  `${a.symbol}:${a.blockchain}:${a.assetId}`.localeCompare(
    `${b.symbol}:${b.blockchain}:${b.assetId}`,
  ),
)

const iconByAssetId: Record<string, string> = {}
const missing: Array<{ assetId: string; symbol: string; blockchain: string }> =
  []

const limit = max ? Math.min(max, tokens.length) : tokens.length
console.log(`1Click tokens: ${tokens.length} (processing ${limit})`)

for (const [idx, token] of tokens.slice(0, limit).entries()) {
  const existing = !force ? findExistingTokenIcon(token.assetId) : null
  if (existing) {
    iconByAssetId[token.assetId] = existing
    continue
  }

  try {
    const coins = await searchCoinGecko(token.symbol)
    const best = pickBestCoin(token, coins)
    if (!best) {
      missing.push(token)
      continue
    }

    let downloaded = false
    const cryptologosKeys = cryptologosKeysFromCoin(best)
    for (const key of cryptologosKeys) {
      const url = `https://cryptologos.cc/logos/${key}-logo.svg`
      const { urlPath, filePath } = tokenIconPath(token.assetId, '.svg')
      try {
        await downloadFile(url, filePath)
        deleteExistingTokenIcons(token.assetId, filePath)
        iconByAssetId[token.assetId] = urlPath
        downloaded = true
        break
      } catch {
        // ignore and continue
      }
    }

    if (!downloaded) {
      const iconUrl = best.large || best.thumb
      if (!iconUrl) {
        missing.push(token)
        continue
      }

      const ext = getImageExtFromUrl(iconUrl)
      const { urlPath, filePath } = tokenIconPath(token.assetId, ext)
      await downloadFile(iconUrl, filePath)
      deleteExistingTokenIcons(token.assetId, filePath)
      iconByAssetId[token.assetId] = urlPath
    }

    if (delayMs) await sleep(delayMs)
  } catch (err) {
    console.error(
      `[${idx + 1}/${limit}] failed ${token.symbol} ${token.blockchain} ${token.assetId}`,
      err,
    )
    missing.push(token)
  }
}

const generatedAtIso = new Date().toISOString()
const iconTsPath = path.resolve(
  process.cwd(),
  'src/shared/domain/tokenIcons.ts',
)
fs.writeFileSync(
  iconTsPath,
  formatTokenIconsTs({ generatedAtIso, iconByAssetId }),
)

const reportPath = path.resolve(
  process.cwd(),
  'tmp/oneclick-token-icons.report.json',
)
fs.mkdirSync(path.dirname(reportPath), { recursive: true })
fs.writeFileSync(
  reportPath,
  stableJson({
    generatedAtIso,
    totalTokens: tokens.length,
    iconsFound: Object.keys(iconByAssetId).length,
    missing,
    checksum: crypto
      .createHash('sha256')
      .update(stableJson(iconByAssetId))
      .digest('hex'),
  }),
)

console.log(`Wrote ${Object.keys(iconByAssetId).length} icons mapping entries`)
console.log(`Report: ${path.relative(process.cwd(), reportPath)}`)
if (missing.length) {
  console.log(`Missing icons: ${missing.length}`)
  console.log('Re-run with --force after fixing symbols if needed.')
}
