import type {
  BasketComponent,
  BasketComponentTokenOption,
  GroupedBasketComponentTokenOption,
} from './types'
import {
  getChainAbbrFromSlug,
  getChainIconSrcFromSlug,
} from '@/client/ui/lib/chainDisplay'

export function getComponentTokenById(
  componentTokenOptions: Array<BasketComponentTokenOption>,
): Map<string, BasketComponentTokenOption> {
  return new Map(componentTokenOptions.map((t) => [t.id, t] as const))
}

export function getAddableComponentTokens(
  componentTokenOptions: Array<BasketComponentTokenOption>,
  components: Array<BasketComponent>,
): Array<BasketComponentTokenOption> {
  const selected = new Set(components.map((c) => c.assetId))
  return componentTokenOptions.filter((t) => !selected.has(t.id))
}

export function filterAddableComponentTokens(
  addableTokens: Array<BasketComponentTokenOption>,
  tokenSearch: string,
): Array<BasketComponentTokenOption> {
  const q = tokenSearch.trim().toLowerCase()
  if (!q) return addableTokens

  return addableTokens.filter((t) => {
    const symbol = t.symbol.toLowerCase()
    const id = t.id.toLowerCase()
    return symbol.includes(q) || id.includes(q)
  })
}

export function groupAddableComponentTokens(
  filteredAddableTokens: Array<BasketComponentTokenOption>,
): Array<GroupedBasketComponentTokenOption> {
  const byToken = new Map<string, Array<BasketComponentTokenOption>>()
  for (const t of filteredAddableTokens) {
    const tokenKey = t.symbol.trim().toUpperCase() || t.id
    const existing = byToken.get(tokenKey)
    if (existing) {
      existing.push(t)
      continue
    }
    byToken.set(tokenKey, [t])
  }

  return Array.from(byToken.entries())
    .map(([tokenKey, tokens]) => {
      const sortedTokens = tokens.slice().sort((a, b) => {
        const byChain = getChainAbbrFromSlug(a.blockchain).localeCompare(
          getChainAbbrFromSlug(b.blockchain),
        )
        if (byChain !== 0) return byChain
        return a.id.localeCompare(b.id)
      })

      const hasMultipleChains =
        new Set(sortedTokens.map((t) => t.blockchain)).size > 1
      const displayToken =
        sortedTokens.find((t) => Boolean(t.icon)) ?? sortedTokens[0]

      return {
        tokenKey,
        symbol: displayToken.symbol || tokenKey,
        icon: displayToken.icon,
        hasMultipleChains,
        rows: sortedTokens.map((token) => ({
          ...token,
          chainAbbr: getChainAbbrFromSlug(token.blockchain),
          chainIconSrc: getChainIconSrcFromSlug(token.blockchain),
        })),
      }
    })
    .sort((a, b) => a.symbol.localeCompare(b.symbol))
}

export function resolvePendingTokenId(
  pendingTokenId: string,
  filteredAddableTokens: Array<BasketComponentTokenOption>,
): string {
  if (!filteredAddableTokens.length) return ''

  const addableIds = new Set(filteredAddableTokens.map((t) => t.id))
  if (pendingTokenId && addableIds.has(pendingTokenId)) return pendingTokenId

  return filteredAddableTokens[0].id
}
