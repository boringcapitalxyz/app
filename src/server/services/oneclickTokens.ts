import type { OneClickTokenResponse } from '@/server/integrations/oneclick'

import { oneClickTokens } from '@/server/integrations/oneclick'

let oneClickTokensCache:
  | { tokens: Array<OneClickTokenResponse>; fetchedAtMs: number }
  | undefined

export async function getOneClickTokenList(): Promise<
  Array<OneClickTokenResponse>
> {
  const nowMs = Date.now()
  const cached = oneClickTokensCache
  if (cached && nowMs - cached.fetchedAtMs < 60_000) return cached.tokens

  const tokens = await oneClickTokens()
  oneClickTokensCache = { tokens, fetchedAtMs: nowMs }
  return tokens
}
