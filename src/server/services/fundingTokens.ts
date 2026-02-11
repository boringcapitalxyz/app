import type { Token } from '@/shared/domain/types'

import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import { getIntentTokenMetadata } from '@/server/services/tokenMetadata'
import { getTokenIconSrc } from '@/shared/domain/tokenIcons'

let oneClickFundingTokensCache:
  | { tokens: Array<Token>; fetchedAtMs: number }
  | undefined

const ALLOWED_FUNDING_SYMBOLS: ReadonlySet<string> = new Set(['USDC', 'USDT'])
const SUPPORTED_FUNDING_CHAINS: ReadonlySet<string> = new Set([
  'near',
  'sol',
  'eth',
  'base',
  'arb',
  'op',
  'bsc',
  'pol',
  'avax',
  'gnosis',
])

function isAllowedFundingSymbol(symbol: string): boolean {
  return ALLOWED_FUNDING_SYMBOLS.has(symbol.trim().toUpperCase())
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

export async function getFundingTokens(): Promise<Array<Token>> {
  const nowMs = Date.now()
  const cached = oneClickFundingTokensCache
  let tokens: Array<Token>
  if (cached && nowMs - cached.fetchedAtMs < 60_000) {
    tokens = cached.tokens
  } else {
    const oneClickTokenList = await getOneClickTokenList()
    tokens = oneClickTokenList
      .filter(
        (t) =>
          isAllowedFundingSymbol(t.symbol) &&
          SUPPORTED_FUNDING_CHAINS.has(
            normalizeOneClickChainSlug(t.blockchain),
          ),
      )
      .map((t) => ({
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
    return {
      ...t,
      symbol: meta?.symbol ?? t.symbol,
      icon: getTokenIconSrc(t.id) ?? meta?.icon,
    }
  })
}

export async function getFundingTokenMeta(
  id: string,
): Promise<Token | undefined> {
  const fundingTokens = await getFundingTokens()
  return fundingTokens.find((t) => t.id === id)
}
