import type {
  BucketComponent,
  BucketComponentTokenOption,
  GroupedBucketComponentTokenOption,
} from './types'
import {
  getChainAbbrFromSlug,
  getChainIconSrcFromSlug,
} from '@/client/ui/lib/chainDisplay'
import { resolveDisplayTokenSymbol } from '@/shared/domain/displayTokenSymbol'

const CHAIN_SLUG_ALIASES: Record<string, string> = {
  solana: 'sol',
  ethereum: 'eth',
  arbitrum: 'arb',
  optimism: 'op',
  polygon: 'pol',
  avalanche: 'avax',
}

const CHAIN_VOLUME_FALLBACK_RANK: Record<string, number> = {
  eth: 100,
  sol: 95,
  base: 90,
  arb: 85,
  bsc: 80,
  pol: 75,
  op: 70,
  near: 65,
  avax: 60,
  tron: 55,
  gnosis: 50,
  btc: 45,
  xrp: 40,
  doge: 35,
  zec: 30,
}

function toFiniteNumber(input: number | undefined): number | undefined {
  if (typeof input !== 'number') return undefined
  if (!Number.isFinite(input)) return undefined
  return input
}

function normalizeTokenSymbol(symbol: string): string {
  return symbol.trim().toUpperCase()
}

function normalizeChainSlug(slug: string): string {
  const key = slug.trim().toLowerCase()
  if (!key) return ''
  return CHAIN_SLUG_ALIASES[key] ?? key
}

function getFallbackChainRank(slug: string): number {
  const key = normalizeChainSlug(slug)
  return CHAIN_VOLUME_FALLBACK_RANK[key] ?? 0
}

function compareByVolumeAndChainPreference(
  a: BucketComponentTokenOption,
  b: BucketComponentTokenOption,
): number {
  const volumeA = toFiniteNumber(a.volume24hUsd)
  const volumeB = toFiniteNumber(b.volume24hUsd)
  const hasVolumeA = volumeA !== undefined
  const hasVolumeB = volumeB !== undefined

  if (hasVolumeA && hasVolumeB && volumeA !== volumeB) {
    return volumeB - volumeA
  }
  if (hasVolumeA && !hasVolumeB) return -1
  if (!hasVolumeA && hasVolumeB) return 1

  const rankA = getFallbackChainRank(a.blockchain)
  const rankB = getFallbackChainRank(b.blockchain)
  if (rankA !== rankB) return rankB - rankA

  const byChain = getChainAbbrFromSlug(a.blockchain).localeCompare(
    getChainAbbrFromSlug(b.blockchain),
  )
  if (byChain !== 0) return byChain

  return a.id.localeCompare(b.id)
}

export function normalizeComponentTokenOptions(
  componentTokenOptions: Array<BucketComponentTokenOption>,
): Array<BucketComponentTokenOption> {
  return componentTokenOptions.map((token) => {
    const displaySymbol = resolveDisplayTokenSymbol({
      assetId: token.id,
      symbol: token.symbol,
    })
    if (!displaySymbol || displaySymbol === token.symbol) return token
    return { ...token, symbol: displaySymbol }
  })
}

export function getComponentTokenById(
  componentTokenOptions: Array<BucketComponentTokenOption>,
): Map<string, BucketComponentTokenOption> {
  return new Map(componentTokenOptions.map((t) => [t.id, t] as const))
}

export function getAddableComponentTokens(
  componentTokenOptions: Array<BucketComponentTokenOption>,
  components: Array<BucketComponent>,
): Array<BucketComponentTokenOption> {
  const selectedAssetIds = new Set(components.map((c) => c.assetId))
  const optionById = getComponentTokenById(componentTokenOptions)
  const selectedSymbols = new Set(
    components
      .map((c) => c.token?.symbol ?? optionById.get(c.assetId)?.symbol ?? '')
      .map(normalizeTokenSymbol)
      .filter(Boolean),
  )

  return componentTokenOptions.filter((token) => {
    if (selectedAssetIds.has(token.id)) return false

    const symbol = normalizeTokenSymbol(token.symbol)
    if (!symbol) return true
    return !selectedSymbols.has(symbol)
  })
}

export function filterAddableComponentTokens(
  addableTokens: Array<BucketComponentTokenOption>,
  tokenSearch: string,
): Array<BucketComponentTokenOption> {
  const q = tokenSearch.trim().toLowerCase()
  if (!q) return addableTokens

  return addableTokens.filter((t) => t.symbol.toLowerCase().includes(q))
}

export function groupAddableComponentTokens(
  filteredAddableTokens: Array<BucketComponentTokenOption>,
): Array<GroupedBucketComponentTokenOption> {
  const byToken = new Map<string, Array<BucketComponentTokenOption>>()
  for (const t of filteredAddableTokens) {
    const tokenKey = t.symbol.trim().toUpperCase() || t.id
    const existing = byToken.get(tokenKey)
    if (existing) {
      existing.push(t)
      continue
    }
    byToken.set(tokenKey, [t])
  }

  return Array.from(byToken.entries())
    .map(([tokenKey, tokens]) => {
      const sortedTokens = tokens
        .slice()
        .sort(compareByVolumeAndChainPreference)
      const preferredToken = sortedTokens[0]
      const displayToken =
        sortedTokens.find((t) => Boolean(t.icon)) ?? preferredToken

      return {
        tokenKey,
        symbol: displayToken.symbol || tokenKey,
        icon: displayToken.icon,
        preferredToken: {
          ...preferredToken,
          chainAbbr: getChainAbbrFromSlug(preferredToken.blockchain),
          chainIconSrc: getChainIconSrcFromSlug(preferredToken.blockchain),
        },
      }
    })
    .sort((a, b) => a.symbol.localeCompare(b.symbol))
}

export function resolvePendingTokenId(
  pendingTokenId: string,
  groupedFilteredAddableTokens: Array<GroupedBucketComponentTokenOption>,
): string {
  if (!groupedFilteredAddableTokens.length) return ''

  const addableIds = new Set(
    groupedFilteredAddableTokens.map((group) => group.preferredToken.id),
  )
  if (pendingTokenId && addableIds.has(pendingTokenId)) return pendingTokenId

  return groupedFilteredAddableTokens[0].preferredToken.id
}
