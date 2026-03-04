import type { TokenDisplay } from '@/shared/domain/types'
import { resolveDisplayTokenSymbol } from '@/shared/domain/displayTokenSymbol'
import { getTokenIconSrc } from '@/shared/domain/tokenIcons'
import { getCanonicalBucketComponentAssetIdMap } from '@/server/services/componentAssetCanonicalization'
import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import { getIntentTokenMetadata } from '@/server/services/tokenMetadata'
import { isOneClickConfigured } from '@/server/utils/oneclick'

export async function getTokenDisplayByAssetIds(
  assetIds: Array<string>,
): Promise<Map<string, TokenDisplay>> {
  const uniqueIds = Array.from(
    new Set(assetIds.map((id) => id.trim()).filter(Boolean)),
  )
  if (uniqueIds.length === 0) return new Map()

  const canonicalByAssetId =
    await getCanonicalBucketComponentAssetIdMap(uniqueIds)
  const canonicalIds = uniqueIds.map((assetId) => {
    return canonicalByAssetId.get(assetId) ?? assetId
  })
  const metadataIds = Array.from(new Set([...uniqueIds, ...canonicalIds]))

  const metaById = await getIntentTokenMetadata(metadataIds)

  const oneClickSymbolById = new Map<string, string>()
  if (isOneClickConfigured()) {
    try {
      const wanted = new Set(metadataIds)
      const oneClickTokens = await getOneClickTokenList()
      for (const t of oneClickTokens) {
        const canonicalId = canonicalByAssetId.get(t.assetId) ?? t.assetId
        if (wanted.has(t.assetId)) {
          oneClickSymbolById.set(t.assetId, t.symbol)
        }
        if (wanted.has(canonicalId) && !oneClickSymbolById.has(canonicalId)) {
          oneClickSymbolById.set(canonicalId, t.symbol)
        }
      }
    } catch {
      // Best-effort enrichment: callers should still work if 1Click is down.
      oneClickSymbolById.clear()
    }
  }

  const out = new Map<string, TokenDisplay>()
  for (const assetId of uniqueIds) {
    const canonicalId = canonicalByAssetId.get(assetId) ?? assetId
    const meta = metaById.get(canonicalId) ?? metaById.get(assetId)
    const oneClickSymbol =
      oneClickSymbolById.get(canonicalId) ?? oneClickSymbolById.get(assetId)
    const icon =
      getTokenIconSrc(canonicalId) ?? getTokenIconSrc(assetId) ?? meta?.icon

    const metaSymbol =
      meta?.symbol && meta.symbol !== canonicalId && meta.symbol !== assetId
        ? meta.symbol
        : undefined
    const symbol = resolveDisplayTokenSymbol({
      assetId: canonicalId,
      symbol: metaSymbol ?? oneClickSymbol,
    })

    // Keep payloads small: only include token meta if we have a better symbol or an icon.
    if (symbol === canonicalId && !icon) continue

    out.set(assetId, { symbol, ...(icon ? { icon } : {}) })
  }

  return out
}
