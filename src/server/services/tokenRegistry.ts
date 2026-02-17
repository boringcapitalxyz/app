import { sql } from 'kysely'

import type { OneClickTokenResponse } from '@/server/integrations/oneclick'

import { getAppDb } from '@/server/db/appDb'
import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import { getCoinGeckoIdForAssetId } from '@/server/services/assetIdToCoingecko'
import {
  isOneClickConfigured,
  normalizeOneClickChainSlug,
} from '@/server/utils/oneclick'
import { getTokenIconSrc } from '@/shared/domain/tokenIcons'

const TOKEN_REGISTRY_REFRESH_TTL_MS = 60_000

let lastTokenRegistryRefreshAtMs = 0
let tokenRegistryRefreshInFlight: Promise<void> | null = null

export type V2TokenRegistryRow = {
  token_id: string
  chain_type: string
  contract_address: string | null
  decimals: number
  symbol: string
  name: string | null
  icon_url: string | null
  coingecko_id: string | null
  source: string
  updated_at: string
}

function toChainType(blockchain: string): 'near' | 'evm' | 'solana' {
  const normalized = normalizeOneClickChainSlug(blockchain)
  if (normalized === 'near') return 'near'
  if (normalized === 'sol') return 'solana'
  return 'evm'
}

function floorToHour(date: Date): Date {
  return new Date(
    Math.floor(date.getTime() / (60 * 60 * 1000)) * 60 * 60 * 1000,
  )
}

function floorToDay(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  )
}

function buildOneClickSnapshotRows(args: {
  tokens: Array<OneClickTokenResponse>
  now: Date
}): Array<{
  token_id: string
  interval: '1h' | '1d'
  t: string
  price_usd: string
  source: 'oneclick'
  fetched_at: string
}> {
  const hourBucket = floorToHour(args.now).toISOString()
  const dayBucket = floorToDay(args.now).toISOString()
  const fetchedAt = args.now.toISOString()

  const rows: Array<{
    token_id: string
    interval: '1h' | '1d'
    t: string
    price_usd: string
    source: 'oneclick'
    fetched_at: string
  }> = []

  for (const token of args.tokens) {
    if (!Number.isFinite(token.price) || token.price <= 0) continue
    const price = String(token.price)

    rows.push({
      token_id: token.assetId,
      interval: '1h',
      t: hourBucket,
      price_usd: price,
      source: 'oneclick',
      fetched_at: fetchedAt,
    })

    rows.push({
      token_id: token.assetId,
      interval: '1d',
      t: dayBucket,
      price_usd: price,
      source: 'oneclick',
      fetched_at: fetchedAt,
    })
  }

  return rows
}

async function upsertOneClickSnapshotPrices(args: {
  tokens: Array<OneClickTokenResponse>
  now: Date
}): Promise<void> {
  const rows = buildOneClickSnapshotRows(args)
  if (rows.length === 0) return

  const db = getAppDb()
  await db
    .insertInto('v2_token_price_points')
    .values(rows)
    .onConflict((oc) =>
      oc.columns(['token_id', 'interval', 't', 'source']).doUpdateSet({
        price_usd: sql`excluded.price_usd`,
        fetched_at: sql`excluded.fetched_at`,
      }),
    )
    .execute()
}

export async function upsertV2TokenRegistryFromOneClick(): Promise<void> {
  if (!isOneClickConfigured()) return

  const tokens = await getOneClickTokenList()
  if (tokens.length === 0) return

  const now = new Date()
  const nowIso = now.toISOString()

  const rows = tokens.map((token) => ({
    token_id: token.assetId,
    chain_type: toChainType(token.blockchain),
    contract_address: token.contractAddress ?? null,
    decimals: token.decimals,
    symbol: token.symbol,
    name: token.symbol,
    icon_url: getTokenIconSrc(token.assetId) ?? null,
    coingecko_id: getCoinGeckoIdForAssetId(token.assetId) ?? null,
    source: 'oneclick_tokens' as const,
    updated_at: nowIso,
  }))

  const db = getAppDb()
  await db
    .insertInto('v2_tokens')
    .values(rows)
    .onConflict((oc) =>
      oc.column('token_id').doUpdateSet({
        chain_type: sql`excluded.chain_type`,
        contract_address: sql`excluded.contract_address`,
        decimals: sql`excluded.decimals`,
        symbol: sql`excluded.symbol`,
        name: sql`excluded.name`,
        icon_url: sql`coalesce(excluded.icon_url, v2_tokens.icon_url)`,
        coingecko_id: sql`coalesce(excluded.coingecko_id, v2_tokens.coingecko_id)`,
        source: sql`excluded.source`,
        updated_at: sql`excluded.updated_at`,
      }),
    )
    .execute()

  await upsertOneClickSnapshotPrices({ tokens, now })
}

export async function ensureV2TokenRegistryFresh(args?: {
  force?: boolean
}): Promise<void> {
  const force = args?.force === true
  const nowMs = Date.now()

  if (
    !force &&
    nowMs - lastTokenRegistryRefreshAtMs < TOKEN_REGISTRY_REFRESH_TTL_MS
  ) {
    return
  }

  if (tokenRegistryRefreshInFlight) {
    await tokenRegistryRefreshInFlight
    return
  }

  tokenRegistryRefreshInFlight = (async () => {
    try {
      await upsertV2TokenRegistryFromOneClick()
      lastTokenRegistryRefreshAtMs = Date.now()
    } finally {
      tokenRegistryRefreshInFlight = null
    }
  })()

  await tokenRegistryRefreshInFlight
}

export async function getV2TokenRegistryByIds(
  tokenIds: Array<string>,
): Promise<Map<string, V2TokenRegistryRow>> {
  const uniqueIds = Array.from(
    new Set(tokenIds.map((id) => id.trim()).filter(Boolean)),
  )
  if (uniqueIds.length === 0) return new Map()

  const db = getAppDb()
  const rows = await db
    .selectFrom('v2_tokens')
    .selectAll()
    .where('token_id', 'in', uniqueIds)
    .execute()

  return new Map(rows.map((row) => [row.token_id, row]))
}

export async function getV2TokenRegistryRow(
  tokenId: string,
): Promise<V2TokenRegistryRow | null> {
  const normalized = tokenId.trim()
  if (!normalized) return null

  const db = getAppDb()
  const row = await db
    .selectFrom('v2_tokens')
    .selectAll()
    .where('token_id', '=', normalized)
    .executeTakeFirst()

  return row ?? null
}
