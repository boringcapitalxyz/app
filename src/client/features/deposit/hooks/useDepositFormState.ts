import { useEffect, useMemo, useState } from 'react'

import type { DepositToken, DepositType } from '../types'

import { getChainLabelFromSlug } from '@/shared/domain/assetId'

type OriginChainOption = { slug: string; label: string }
type SymbolOption = { symbol: string; icon?: string }

function normalizeSymbol(symbol: string) {
  return symbol.trim().toUpperCase()
}

function normalizeChainSlug(slug: string | null | undefined) {
  return slug?.trim().toLowerCase() ?? ''
}

export function useDepositFormState(tokens: Array<DepositToken>) {
  const symbolOptions = useMemo<Array<SymbolOption>>(() => {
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
  }, [tokens])

  const availableSymbols = useMemo(() => {
    return symbolOptions.map((o) => o.symbol)
  }, [symbolOptions])

  const [symbol, setSymbol] = useState('')
  const [originChainSlug, setOriginChainSlug] = useState('')
  const [amount, setAmount] = useState('')
  const [slippageBps, setSlippageBps] = useState('50')

  const originChainOptions = useMemo<Array<OriginChainOption>>(() => {
    if (!symbol) return []

    const bySlug = new Map<string, { label: string }>()
    for (const token of tokens) {
      if (normalizeSymbol(token.symbol) !== symbol) continue
      const slug = normalizeChainSlug(token.blockchain)
      if (!slug) continue
      if (bySlug.has(slug)) continue
      bySlug.set(slug, { label: getChainLabelFromSlug(slug) })
    }

    return Array.from(bySlug.entries()).map(([slug, meta]) => ({
      slug,
      label: meta.label,
    }))
  }, [symbol, tokens])

  useEffect(() => {
    if (!availableSymbols.length) return
    if (!symbol || !availableSymbols.includes(symbol)) {
      setSymbol(availableSymbols[0])
    }
  }, [availableSymbols, symbol])

  useEffect(() => {
    if (!originChainOptions.length) return
    if (originChainOptions.some((c) => c.slug === originChainSlug)) return
    setOriginChainSlug(originChainOptions[0].slug)
  }, [originChainOptions, originChainSlug])

  const originToken = useMemo(() => {
    if (!symbol || !originChainSlug) return null

    const matches = tokens.filter(
      (t) =>
        normalizeSymbol(t.symbol) === symbol &&
        normalizeChainSlug(t.blockchain) === originChainSlug,
    )

    const preferred = matches.find((t) => t.id.startsWith('1cs_v1:'))
    if (preferred) return preferred
    if (matches.length > 0) return matches[0]
    return null
  }, [originChainSlug, symbol, tokens])

  const originAssetId = originToken?.id ?? ''

  const destinationToken = useMemo(() => {
    if (!originToken) return null

    if (originToken.id.startsWith('1cs_v1:')) {
      return (
        tokens.find(
          (t) =>
            !t.id.startsWith('1cs_v1:') && normalizeSymbol(t.symbol) === symbol,
        ) ?? null
      )
    }

    return originToken
  }, [originToken, symbol, tokens])

  const destinationAssetId = destinationToken?.id ?? ''

  const depositType: DepositType = useMemo(() => {
    if (!originToken) return 'ORIGIN_CHAIN'
    return originToken.blockchain === 'near' ? 'INTENTS' : 'ORIGIN_CHAIN'
  }, [originToken])

  return {
    amount,
    availableSymbols,
    depositType,
    destinationAssetId,
    destinationToken,
    originAssetId,
    originChainOptions,
    originChainSlug,
    originToken,
    setAmount,
    setOriginChainSlug,
    setSlippageBps,
    setSymbol,
    slippageBps,
    symbol,
    symbolOptions,
  }
}
