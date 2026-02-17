import { getOrSetCache } from '@/server/lib/cache'
import {
  ensureV2TokenRegistryFresh,
  getV2TokenRegistryByIds,
} from '@/server/services/tokenRegistry'

export type IntentTokenMetadata = {
  symbol?: string
  icon?: string
}

export async function getIntentTokenMetadata(
  tokenIds: Array<string>,
): Promise<Map<string, IntentTokenMetadata>> {
  const uniqueIds = Array.from(
    new Set(tokenIds.map((tokenId) => tokenId.trim()).filter(Boolean)),
  )
  if (uniqueIds.length === 0) return new Map()

  uniqueIds.sort()

  const out = await getOrSetCache({
    key: `v2:intents:token-meta:${uniqueIds.join('|')}`,
    ttlMs: 60_000,
    factory: async () => {
      try {
        await ensureV2TokenRegistryFresh()
      } catch {
        // If 1Click is unavailable, still return whatever already exists in DB.
      }

      let rowsById = await getV2TokenRegistryByIds(uniqueIds)

      if (rowsById.size < uniqueIds.length) {
        try {
          await ensureV2TokenRegistryFresh({ force: true })
          rowsById = await getV2TokenRegistryByIds(uniqueIds)
        } catch {
          // Best-effort refresh only.
        }
      }

      return uniqueIds.map((tokenId) => {
        const row = rowsById.get(tokenId)
        return {
          tokenId,
          symbol: row?.symbol ?? undefined,
          icon: row?.icon_url ?? undefined,
        }
      })
    },
  })

  const byId = new Map<string, IntentTokenMetadata>()
  for (const row of out) {
    if (!row.symbol && !row.icon) continue
    byId.set(row.tokenId, {
      symbol: row.symbol,
      icon: row.icon,
    })
  }
  return byId
}
