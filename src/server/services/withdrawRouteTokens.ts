import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import { getIntentTokenMetadata } from '@/server/services/tokenMetadata'
import { isNearDirectWithdrawEnabled } from '@/server/services/withdrawDirectConfig'
import { normalizeOneClickChainSlug } from '@/server/utils/oneclick'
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

  const symbol = normalizeSymbol(originToken.symbol)
  if (!symbol) return []

  const candidates = oneClickTokens.filter((token) => {
    return normalizeSymbol(token.symbol) === symbol
  })
  if (!candidates.some((token) => token.assetId === originAssetId)) {
    candidates.push(originToken)
  }

  const tokenIds = Array.from(
    new Set(candidates.map((token) => token.assetId).filter(Boolean)),
  )
  const metaById = await getIntentTokenMetadata(tokenIds)

  const byIdAndChain = new Map<string, WithdrawRouteToken>()

  function upsert(token: WithdrawRouteToken): void {
    const key = `${token.id}:${token.blockchain}`
    byIdAndChain.set(key, token)
  }

  for (const token of candidates) {
    const blockchain = normalizeOneClickChainSlug(token.blockchain)
    if (!blockchain) continue
    if (UNSUPPORTED_WITHDRAW_ROUTE_CHAINS.has(blockchain)) continue

    const meta = metaById.get(token.assetId)
    upsert({
      id: token.assetId,
      symbol: meta?.symbol ?? token.symbol,
      decimals: token.decimals,
      blockchain,
      routeType: 'oneclick',
      icon: getTokenIconSrc(token.assetId) ?? meta?.icon,
    })

    if (
      token.assetId === originAssetId &&
      isNearDirectWithdrawEnabled(token.assetId)
    ) {
      upsert({
        id: token.assetId,
        symbol: meta?.symbol ?? token.symbol,
        decimals: token.decimals,
        blockchain: 'near',
        routeType: 'near_direct',
        icon: getTokenIconSrc(token.assetId) ?? meta?.icon,
      })
    }
  }

  return Array.from(byIdAndChain.values())
}
