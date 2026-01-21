import type { Token } from '@/shared/domain/types'

import { mockFundingTokens } from '@/server/mocks/catalog'
import { oneClickTokens } from '@/server/integrations/oneclick'
import { isOneClickConfigured } from '@/server/utils/oneclick'

export async function getFundingTokens(): Promise<Array<Token>> {
  if (!isOneClickConfigured()) {
    return mockFundingTokens
  }

  const oneClickTokenList = await oneClickTokens()
  const byId = new Map(oneClickTokenList.map((t) => [t.assetId, t]))

  return mockFundingTokens.map((t) => {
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

export async function getFundingTokenMeta(
  id: string,
): Promise<Token | undefined> {
  const fundingTokens = await getFundingTokens()
  return fundingTokens.find((t) => t.id === id)
}
