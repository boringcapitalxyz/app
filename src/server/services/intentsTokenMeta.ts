import { getOrSetCache } from '@/server/lib/cache'
import { getCanonicalBucketComponentAssetIdMap } from '@/server/services/componentAssetCanonicalization'
import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import { getIntentTokenMetadata } from '@/server/services/tokenMetadata'
import { normalizeOneClickChainSlug } from '@/server/utils/oneclick'
import { resolveDisplayTokenSymbol } from '@/shared/domain/displayTokenSymbol'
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
      const canonicalByTokenId =
        await getCanonicalBucketComponentAssetIdMap(unique)
      const canonicalIds = unique.map((tokenId) => {
        return canonicalByTokenId.get(tokenId) ?? tokenId
      })

      const oneClick = await getOneClickTokenList()
      const oneClickById = new Map(oneClick.map((t) => [t.assetId, t]))
      const oneClickByCanonicalId = new Map<string, (typeof oneClick)[number]>()

      for (const token of oneClick) {
        const canonicalId =
          canonicalByTokenId.get(token.assetId) ?? token.assetId
        if (oneClickByCanonicalId.has(canonicalId)) continue
        oneClickByCanonicalId.set(canonicalId, token)
      }

      const metaById = await getIntentTokenMetadata(
        Array.from(new Set([...unique, ...canonicalIds])),
      )

      return unique.map((tokenId) => {
        const canonicalTokenId = canonicalByTokenId.get(tokenId) ?? tokenId
        const oneClickToken =
          oneClickById.get(tokenId) ??
          oneClickById.get(canonicalTokenId) ??
          oneClickByCanonicalId.get(canonicalTokenId)
        const meta = metaById.get(canonicalTokenId) ?? metaById.get(tokenId)
        const icon =
          getTokenIconSrc(canonicalTokenId) ??
          getTokenIconSrc(tokenId) ??
          meta?.icon
        const symbol = resolveDisplayTokenSymbol({
          assetId: canonicalTokenId,
          symbol: meta?.symbol ?? oneClickToken?.symbol,
        })

        if (!oneClickToken) {
          return {
            id: tokenId,
            symbol,
            decimals: 0,
            blockchain: 'unknown',
            icon,
          }
        }

        const transferAssetId = oneClickToken.assetId.startsWith('1cs_v1:')
          ? oneClickToken.assetId
          : undefined

        return {
          id: tokenId,
          symbol,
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
