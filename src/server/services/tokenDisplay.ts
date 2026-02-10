import type { TokenDisplay } from '@/shared/domain/types'
import { getTokenIconSrc } from '@/shared/domain/tokenIcons'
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

  const metaById = await getIntentTokenMetadata(uniqueIds)

  const oneClickSymbolById = new Map<string, string>()
  if (isOneClickConfigured()) {
    try {
      const wanted = new Set(uniqueIds)
      const oneClickTokens = await getOneClickTokenList()
      for (const t of oneClickTokens) {
        if (!wanted.has(t.assetId)) continue
        oneClickSymbolById.set(t.assetId, t.symbol)
      }
    } catch {
      // Best-effort enrichment: callers should still work if 1Click is down.
      oneClickSymbolById.clear()
    }
  }

  const out = new Map<string, TokenDisplay>()
  for (const assetId of uniqueIds) {
    const meta = metaById.get(assetId)
    const oneClickSymbol = oneClickSymbolById.get(assetId)
    const icon = getTokenIconSrc(assetId) ?? meta?.icon

    const metaSymbol =
      meta?.symbol && meta.symbol !== assetId ? meta.symbol : undefined
    const symbol = metaSymbol ?? oneClickSymbol ?? assetId

    // Keep payloads small: only include token meta if we have a better symbol or an icon.
    if (symbol === assetId && !icon) continue

    out.set(assetId, { symbol, ...(icon ? { icon } : {}) })
  }

  return out
}
