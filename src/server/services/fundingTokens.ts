import type { Token } from '@/shared/domain/types'

import { mockFundingTokens } from '@/server/mocks/catalog'
import { oneClickTokens } from '@/server/integrations/oneclick'
import { getIntentTokenMetadata } from '@/server/services/tokenMetadata'
import { isOneClickConfigured } from '@/server/utils/oneclick'

export async function getFundingTokens(): Promise<Array<Token>> {
  let tokens = mockFundingTokens

  if (isOneClickConfigured()) {
    const oneClickTokenList = await oneClickTokens()
    const byId = new Map(oneClickTokenList.map((t) => [t.assetId, t]))

    tokens = mockFundingTokens.map((t) => {
      const live = byId.get(t.id)
      if (!live) return t

      return {
        id: live.assetId,
        symbol: live.symbol,
        name: live.symbol,
        decimals: live.decimals,
      }
    })
  }

  const metaById = await getIntentTokenMetadata(tokens.map((t) => t.id))

  return tokens.map((t) => {
    const meta = metaById.get(t.id)
    if (!meta) return t

    return {
      ...t,
      symbol: meta.symbol ?? t.symbol,
      icon: meta.icon ?? t.icon,
    }
  })
}

export async function getFundingTokenMeta(
  id: string,
): Promise<Token | undefined> {
  const fundingTokens = await getFundingTokens()
  return fundingTokens.find((t) => t.id === id)
}
