import type { Token } from '@/shared/domain/types'

import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import { getIntentTokenMetadata } from '@/server/services/tokenMetadata'

let oneClickFundingTokensCache:
  | { tokens: Array<Token>; fetchedAtMs: number }
  | undefined

export async function getFundingTokens(): Promise<Array<Token>> {
  const nowMs = Date.now()
  const cached = oneClickFundingTokensCache
  let tokens: Array<Token>
  if (cached && nowMs - cached.fetchedAtMs < 60_000) {
    tokens = cached.tokens
  } else {
    const oneClickTokenList = await getOneClickTokenList()
    tokens = oneClickTokenList.map((t) => ({
      id: t.assetId,
      symbol: t.symbol,
      name: t.symbol,
      decimals: t.decimals,
    }))
    oneClickFundingTokensCache = { tokens, fetchedAtMs: nowMs }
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
