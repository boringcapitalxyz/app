const DISPLAY_TOKEN_SYMBOL_BY_ASSET_ID = new Map<string, string>([
  ['nep141:wrap.near', 'NEAR'],
])

export function resolveDisplayTokenSymbol(args: {
  assetId: string
  symbol?: string | null
}): string {
  const assetId = args.assetId.trim()
  const symbol = args.symbol?.trim() ?? ''

  const aliasedSymbol = assetId
    ? DISPLAY_TOKEN_SYMBOL_BY_ASSET_ID.get(assetId.toLowerCase())
    : undefined
  if (aliasedSymbol) return aliasedSymbol
  if (symbol) return symbol
  return assetId
}
