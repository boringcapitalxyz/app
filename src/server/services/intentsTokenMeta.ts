import { getOrSetCache } from '@/server/lib/cache'
import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import { getIntentTokenMetadata } from '@/server/services/tokenMetadata'
import { getTokenIconSrc } from '@/shared/domain/tokenIcons'

export type IntentsTokenMeta = {
  id: string
  symbol: string
  decimals: number
  blockchain: string
  priceUsd?: number
  contractAddress?: string
  icon?: string
  transferAssetId?: string
}

function normalizeOneClickChainSlug(raw: string): string {
  const value = raw.trim().toLowerCase()
  const normalized: Record<string, string> = {
    ethereum: 'eth',
    eth: 'eth',
    solana: 'sol',
    sol: 'sol',
    near: 'near',
    arbitrum: 'arb',
    arb: 'arb',
    optimism: 'op',
    op: 'op',
    polygon: 'pol',
    pol: 'pol',
    avalanche: 'avax',
    avax: 'avax',
    'binance-smart-chain': 'bsc',
    binance: 'bsc',
    bsc: 'bsc',
  }

  return normalized[value] ?? value
}

export async function getIntentsTokenMetaByIds(
  tokenIds: Array<string>,
): Promise<Array<IntentsTokenMeta>> {
  const unique = Array.from(
    new Set(tokenIds.map((t) => t.trim()).filter(Boolean)),
  )
  if (unique.length === 0) return []

  unique.sort()

  return getOrSetCache({
    key: `intents:token-meta:${unique.join('|')}`,
    ttlMs: 60_000,
    factory: async () => {
      const oneClick = await getOneClickTokenList()
      const oneClickById = new Map(oneClick.map((t) => [t.assetId, t]))

      const metaById = await getIntentTokenMetadata(unique)

      return unique.map((tokenId) => {
        const oneClickToken = oneClickById.get(tokenId)
        const meta = metaById.get(tokenId)
        const icon = getTokenIconSrc(tokenId) ?? meta?.icon

        if (!oneClickToken) {
          return {
            id: tokenId,
            symbol: meta?.symbol ?? tokenId,
            decimals: 0,
            blockchain: 'unknown',
            icon,
          }
        }

        const transferAssetId = oneClickToken.assetId.startsWith('1cs_v1:')
          ? oneClickToken.assetId
          : undefined

        return {
          id: oneClickToken.assetId,
          symbol: meta?.symbol ?? oneClickToken.symbol,
          decimals: oneClickToken.decimals,
          blockchain: normalizeOneClickChainSlug(oneClickToken.blockchain),
          priceUsd:
            Number.isFinite(oneClickToken.price) && oneClickToken.price > 0
              ? oneClickToken.price
              : undefined,
          contractAddress: oneClickToken.contractAddress,
          icon,
          transferAssetId,
        }
      })
    },
  })
}
