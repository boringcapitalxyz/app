import { getCanonicalBucketComponentAssetIdMap } from '@/server/services/componentAssetCanonicalization'
import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import { getIntentTokenMetadata } from '@/server/services/tokenMetadata'
import { isNearDirectWithdrawEnabled } from '@/server/services/withdrawDirectConfig'
import { normalizeOneClickChainSlug } from '@/server/utils/oneclick'
import { resolveDisplayTokenSymbol } from '@/shared/domain/displayTokenSymbol'
import { getTokenIconSrc } from '@/shared/domain/tokenIcons'

type WithdrawRouteToken = {
  id: string
  symbol: string
  decimals: number
  blockchain: string
  routeType?: 'oneclick' | 'near_direct'
  icon?: string
  transferAssetId?: string
}

const UNSUPPORTED_WITHDRAW_ROUTE_CHAINS = new Set(['hyperliquid', 'internal'])

function normalizeSymbol(value: string): string {
  return value.trim().toUpperCase()
}

export async function listWithdrawRouteTokens(args: {
  originAssetId: string
}): Promise<Array<WithdrawRouteToken>> {
  const originAssetId = args.originAssetId.trim()
  if (!originAssetId) return []

  const oneClickTokens = await getOneClickTokenList()
  const originToken = oneClickTokens.find(
    (token) => token.assetId === originAssetId,
  )
  if (!originToken) return []

  const canonicalByAssetId = await getCanonicalBucketComponentAssetIdMap(
    oneClickTokens.map((token) => token.assetId),
  )
  const canonicalIds = oneClickTokens.map((token) => {
    return canonicalByAssetId.get(token.assetId) ?? token.assetId
  })
  const tokenIdsForMetadata = Array.from(
    new Set([...oneClickTokens.map((token) => token.assetId), ...canonicalIds]),
  )
  const metaById = await getIntentTokenMetadata(tokenIdsForMetadata)

  const displaySymbolById = new Map<string, string>()
  for (const token of oneClickTokens) {
    const canonicalId = canonicalByAssetId.get(token.assetId) ?? token.assetId
    const meta = metaById.get(canonicalId) ?? metaById.get(token.assetId)
    displaySymbolById.set(
      token.assetId,
      resolveDisplayTokenSymbol({
        assetId: canonicalId,
        symbol: meta?.symbol ?? token.symbol,
      }),
    )
  }

  const originSymbol = normalizeSymbol(
    displaySymbolById.get(originToken.assetId) ?? '',
  )
  if (!originSymbol) return []

  const candidates = oneClickTokens.filter((token) => {
    return (
      normalizeSymbol(displaySymbolById.get(token.assetId) ?? '') ===
      originSymbol
    )
  })
  if (!candidates.some((token) => token.assetId === originAssetId)) {
    candidates.push(originToken)
  }

  const byIdAndChain = new Map<string, WithdrawRouteToken>()

  function upsert(token: WithdrawRouteToken): void {
    const key = `${token.id}:${token.blockchain}`
    byIdAndChain.set(key, token)
  }
  for (const token of candidates) {
    const blockchain = normalizeOneClickChainSlug(token.blockchain)
    if (!blockchain) continue
    if (UNSUPPORTED_WITHDRAW_ROUTE_CHAINS.has(blockchain)) continue

    const canonicalId = canonicalByAssetId.get(token.assetId) ?? token.assetId
    const meta = metaById.get(canonicalId) ?? metaById.get(token.assetId)
    const displaySymbol = displaySymbolById.get(token.assetId) ?? token.assetId
    const icon =
      getTokenIconSrc(canonicalId) ??
      getTokenIconSrc(token.assetId) ??
      meta?.icon
    upsert({
      id: token.assetId,
      symbol: displaySymbol,
      decimals: token.decimals,
      blockchain,
      routeType: 'oneclick',
      icon,
    })

    if (
      token.assetId === originAssetId &&
      isNearDirectWithdrawEnabled(token.assetId)
    ) {
      upsert({
        id: token.assetId,
        symbol: displaySymbol,
        decimals: token.decimals,
        blockchain: 'near',
        routeType: 'near_direct',
        icon,
      })
    }
  }

  return Array.from(byIdAndChain.values())
}
