export type SymbolOption = { symbol: string; icon?: string }

type SymbolToken = { symbol: string; icon?: string | null }

export function normalizeSymbol(symbol: string) {
  return symbol.trim().toUpperCase()
}

export function buildSymbolOptions<T extends SymbolToken>(
  tokens: Array<T>,
): Array<SymbolOption> {
  const bySymbol = new Map<string, { icon?: string }>()
  for (const token of tokens) {
    const symbol = normalizeSymbol(token.symbol)
    if (!symbol) continue
    const prev = bySymbol.get(symbol)
    const icon = token.icon?.trim() || undefined
    if (!prev) {
      bySymbol.set(symbol, { icon })
      continue
    }
    if (!prev.icon && icon) prev.icon = icon
  }

  return Array.from(bySymbol.entries()).map(([symbol, meta]) => ({
    symbol,
    icon: meta.icon,
  }))
}
