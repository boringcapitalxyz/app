import { useCallback, useEffect, useMemo, useState } from 'react'

import type { DepositToken } from '@/client/features/deposit'
import type { SupportedFundingWalletType } from '@/client/features/orders/types'
import type { SymbolOption as FundingSymbolOption } from '@/client/ui/lib/tokenSymbolOptions'
import {
  buildSymbolOptions,
  normalizeSymbol,
} from '@/client/ui/lib/tokenSymbolOptions'
import { getChainLabelFromSlug } from '@/shared/domain/assetId'
import {
  convertBaseUnits,
  decimalToBaseUnits,
  formatBaseUnits,
} from '@/shared/domain/units'

const ALLOWED_FUNDING_SYMBOLS: ReadonlySet<string> = new Set(['USDC', 'USDT'])

type TokenBalanceEntry = {
  token: DepositToken
  balanceBaseNative: bigint
  balanceBaseCanonical: bigint
}

type FundingAllocation = { token: DepositToken; amountBase: bigint }

function parseSlippageBps(raw: string, fallback: number): number {
  const n = Number(raw)
  if (!Number.isFinite(n)) return fallback
  return Math.max(0, Math.min(2000, Math.trunc(n)))
}

function isAllowedFundingToken(token: DepositToken): boolean {
  return ALLOWED_FUNDING_SYMBOLS.has(normalizeSymbol(token.symbol))
}

function isValidSpendAmount(raw: string): boolean {
  const value = raw.trim()
  if (!value) return false
  if (!/^\d+(\.\d+)?$/.test(value)) return false
  return Number(value) > 0
}

function getFractionDigits(raw: string): number {
  const value = raw.trim()
  const idx = value.indexOf('.')
  if (idx === -1) return 0
  return value.length - idx - 1
}

function safeParseBaseUnits(raw: string | null | undefined): bigint {
  if (!raw) return 0n
  try {
    return BigInt(raw)
  } catch {
    return 0n
  }
}

export function useBasketOrderFormState(args: {
  tokens: Array<DepositToken>
  balancesByTokenId: Record<string, string>
  depositTokenIds?: Array<string>
  defaultFundingTokenId?: string
  defaultSpendAmount: string
  defaultSlippageBps: number
  walletBalanceBaseCanonical?: bigint | null
  signerChainType: SupportedFundingWalletType | null
  intentsAccountId: string | null
  intentsIsLoading: boolean
  intentsErrorMessage: string | null
}) {
  const depositTokenIdSet = useMemo(() => {
    return new Set((args.depositTokenIds ?? []).filter(Boolean))
  }, [args.depositTokenIds])

  const fundingTokens = useMemo(() => {
    return args.tokens.filter(isAllowedFundingToken)
  }, [args.tokens])

  const fundingSymbolOptions = useMemo<Array<FundingSymbolOption>>(() => {
    const out = buildSymbolOptions(fundingTokens)

    out.sort((a, b) => {
      if (a.symbol === b.symbol) return 0
      if (a.symbol === 'USDC') return -1
      if (b.symbol === 'USDC') return 1
      return a.symbol.localeCompare(b.symbol)
    })

    return out
  }, [fundingTokens])

  const availableFundingSymbols = useMemo(() => {
    return fundingSymbolOptions.map((o) => o.symbol)
  }, [fundingSymbolOptions])

  const [fundingSymbol, setFundingSymbolRaw] = useState<string>('')
  const setFundingSymbol = useCallback((next: string) => {
    setFundingSymbolRaw(normalizeSymbol(next))
  }, [])

  const [spendAmount, setSpendAmount] = useState(args.defaultSpendAmount)
  const [slippageBps, setSlippageBps] = useState(
    String(args.defaultSlippageBps),
  )

  const reset = useCallback(() => {
    // Preserve the funding symbol; when tokens change, the effect below will
    // reconcile it to an available symbol.
    setSpendAmount(args.defaultSpendAmount)
    setSlippageBps(String(args.defaultSlippageBps))
  }, [args.defaultSlippageBps, args.defaultSpendAmount])

  const parsedSlippageBps = useMemo(() => {
    return parseSlippageBps(slippageBps, args.defaultSlippageBps)
  }, [args.defaultSlippageBps, slippageBps])

  const preferredFundingSymbol = useMemo(() => {
    const preferredFromDefault = args.defaultFundingTokenId
      ? fundingTokens.find((t) => t.id === args.defaultFundingTokenId)?.symbol
      : null
    const normalized = preferredFromDefault
      ? normalizeSymbol(preferredFromDefault)
      : ''
    if (normalized && availableFundingSymbols.includes(normalized)) {
      return normalized
    }
    return availableFundingSymbols.at(0) ?? ''
  }, [args.defaultFundingTokenId, availableFundingSymbols, fundingTokens])

  useEffect(() => {
    if (!availableFundingSymbols.length) return
    if (!fundingSymbol || !availableFundingSymbols.includes(fundingSymbol)) {
      setFundingSymbolRaw(preferredFundingSymbol)
    }
  }, [availableFundingSymbols, fundingSymbol, preferredFundingSymbol])

  const symbolTokens = useMemo(() => {
    if (!fundingSymbol) return []
    return fundingTokens.filter(
      (t) => normalizeSymbol(t.symbol) === fundingSymbol,
    )
  }, [fundingSymbol, fundingTokens])

  const canonicalFundingDecimals = useMemo(() => {
    if (symbolTokens.length === 0) return null
    return Math.min(...symbolTokens.map((t) => t.decimals))
  }, [symbolTokens])

  const hasMixedFundingDecimals = useMemo(() => {
    if (canonicalFundingDecimals === null) return false
    return symbolTokens.some((t) => t.decimals !== canonicalFundingDecimals)
  }, [canonicalFundingDecimals, symbolTokens])

  const tokenBalances = useMemo<Array<TokenBalanceEntry>>(() => {
    const out = symbolTokens.map((t) => {
      const balanceBaseNative = safeParseBaseUnits(args.balancesByTokenId[t.id])
      const balanceBaseCanonical =
        canonicalFundingDecimals === null
          ? 0n
          : convertBaseUnits(
              balanceBaseNative,
              t.decimals,
              canonicalFundingDecimals,
            )
      return {
        token: t,
        balanceBaseNative,
        balanceBaseCanonical,
      }
    })
    out.sort((a, b) => {
      if (a.balanceBaseCanonical === b.balanceBaseCanonical) {
        return a.token.id.localeCompare(b.token.id)
      }
      return a.balanceBaseCanonical > b.balanceBaseCanonical ? -1 : 1
    })
    return out
  }, [args.balancesByTokenId, canonicalFundingDecimals, symbolTokens])

  const intentsBalanceBaseCanonical = useMemo(() => {
    if (canonicalFundingDecimals === null) return null
    if (!args.intentsAccountId) return null
    if (args.intentsIsLoading || args.intentsErrorMessage) return null

    return tokenBalances.reduce((sum, t) => sum + t.balanceBaseCanonical, 0n)
  }, [
    args.intentsAccountId,
    args.intentsErrorMessage,
    args.intentsIsLoading,
    canonicalFundingDecimals,
    tokenBalances,
  ])

  const intentsMaxSpendAmount = useMemo(() => {
    if (canonicalFundingDecimals === null) return null
    if (intentsBalanceBaseCanonical === null) return null
    return formatBaseUnits(
      intentsBalanceBaseCanonical,
      canonicalFundingDecimals,
    )
  }, [canonicalFundingDecimals, intentsBalanceBaseCanonical])

  const spendAmountFractionDigits = useMemo(() => {
    return getFractionDigits(spendAmount)
  }, [spendAmount])

  const isSpendAmountTooPrecise = useMemo(() => {
    if (canonicalFundingDecimals === null) return false
    if (!isValidSpendAmount(spendAmount)) return false
    return spendAmountFractionDigits > canonicalFundingDecimals
  }, [canonicalFundingDecimals, spendAmount, spendAmountFractionDigits])

  const spendAmountBaseCanonical = useMemo(() => {
    if (canonicalFundingDecimals === null) return null
    if (!isValidSpendAmount(spendAmount)) return null
    if (spendAmountFractionDigits > canonicalFundingDecimals) return null
    try {
      return decimalToBaseUnits(spendAmount.trim(), canonicalFundingDecimals)
    } catch {
      return null
    }
  }, [canonicalFundingDecimals, spendAmount, spendAmountFractionDigits])

  const isSpendAmountValid = spendAmountBaseCanonical !== null

  const requestedAmountFormatted = useMemo(() => {
    if (canonicalFundingDecimals === null) return null
    if (spendAmountBaseCanonical === null) return null
    return formatBaseUnits(spendAmountBaseCanonical, canonicalFundingDecimals)
  }, [canonicalFundingDecimals, spendAmountBaseCanonical])

  const missingIntentsBalanceBaseCanonical = useMemo(() => {
    if (spendAmountBaseCanonical === null) return null
    if (intentsBalanceBaseCanonical === null) return null
    return spendAmountBaseCanonical > intentsBalanceBaseCanonical
      ? spendAmountBaseCanonical - intentsBalanceBaseCanonical
      : 0n
  }, [intentsBalanceBaseCanonical, spendAmountBaseCanonical])

  const intentsUsableFormatted = intentsMaxSpendAmount

  const walletAvailableBaseCanonical = useMemo(() => {
    if (canonicalFundingDecimals === null) return null
    if (!args.walletBalanceBaseCanonical) return 0n
    return args.walletBalanceBaseCanonical > 0n
      ? args.walletBalanceBaseCanonical
      : 0n
  }, [args.walletBalanceBaseCanonical, canonicalFundingDecimals])

  const walletAvailableFormatted = useMemo(() => {
    if (canonicalFundingDecimals === null) return null
    if (walletAvailableBaseCanonical === null) return null
    return formatBaseUnits(
      walletAvailableBaseCanonical,
      canonicalFundingDecimals,
    )
  }, [canonicalFundingDecimals, walletAvailableBaseCanonical])

  const totalAvailableBaseCanonical = useMemo(() => {
    if (intentsBalanceBaseCanonical === null) return null
    const walletBalanceCanonical = walletAvailableBaseCanonical ?? 0n
    return intentsBalanceBaseCanonical + walletBalanceCanonical
  }, [intentsBalanceBaseCanonical, walletAvailableBaseCanonical])

  const totalAvailableFormatted = useMemo(() => {
    if (canonicalFundingDecimals === null) return null
    if (totalAvailableBaseCanonical === null) return null
    return formatBaseUnits(
      totalAvailableBaseCanonical,
      canonicalFundingDecimals,
    )
  }, [canonicalFundingDecimals, totalAvailableBaseCanonical])

  const missingTotalBalanceBaseCanonical = useMemo(() => {
    if (spendAmountBaseCanonical === null) return null
    if (totalAvailableBaseCanonical === null) return null
    return spendAmountBaseCanonical > totalAvailableBaseCanonical
      ? spendAmountBaseCanonical - totalAvailableBaseCanonical
      : 0n
  }, [spendAmountBaseCanonical, totalAvailableBaseCanonical])

  const missingTotalBalanceFormatted = useMemo(() => {
    if (canonicalFundingDecimals === null) return null
    if (missingTotalBalanceBaseCanonical === null) return null
    if (missingTotalBalanceBaseCanonical <= 0n) return null
    return formatBaseUnits(
      missingTotalBalanceBaseCanonical,
      canonicalFundingDecimals,
    )
  }, [canonicalFundingDecimals, missingTotalBalanceBaseCanonical])

  const missingIntentsBalanceFormatted = useMemo(() => {
    if (canonicalFundingDecimals === null) return null
    if (missingIntentsBalanceBaseCanonical === null) return null
    if (missingIntentsBalanceBaseCanonical <= 0n) return null
    return formatBaseUnits(
      missingIntentsBalanceBaseCanonical,
      canonicalFundingDecimals,
    )
  }, [canonicalFundingDecimals, missingIntentsBalanceBaseCanonical])

  const hasShortfall = Boolean(missingIntentsBalanceFormatted)

  const suggestedDepositAmount = useMemo(() => {
    if (!fundingSymbol) return null
    if (canonicalFundingDecimals === null) return null
    if (!spendAmount || !isValidSpendAmount(spendAmount)) return null
    if (!args.intentsAccountId) return spendAmount
    if (missingIntentsBalanceBaseCanonical === null) return spendAmount
    if (missingIntentsBalanceBaseCanonical <= 0n) return spendAmount
    return formatBaseUnits(
      missingIntentsBalanceBaseCanonical,
      canonicalFundingDecimals,
    )
  }, [
    args.intentsAccountId,
    canonicalFundingDecimals,
    fundingSymbol,
    missingIntentsBalanceBaseCanonical,
    spendAmount,
  ])

  const fundingAllocations = useMemo<Array<FundingAllocation>>(() => {
    if (!fundingSymbol) return []
    if (canonicalFundingDecimals === null) return []
    if (spendAmountBaseCanonical === null) return []

    let remaining = spendAmountBaseCanonical
    const out: Array<FundingAllocation> = []
    for (const entry of tokenBalances) {
      if (remaining <= 0n) break
      if (entry.balanceBaseCanonical <= 0n) continue
      const useCanonical =
        entry.balanceBaseCanonical >= remaining
          ? remaining
          : entry.balanceBaseCanonical
      if (useCanonical <= 0n) continue

      out.push({
        token: entry.token,
        amountBase: convertBaseUnits(
          useCanonical,
          canonicalFundingDecimals,
          entry.token.decimals,
        ),
      })
      remaining -= useCanonical
    }
    return out
  }, [
    canonicalFundingDecimals,
    fundingSymbol,
    spendAmountBaseCanonical,
    tokenBalances,
  ])

  const fundingAllocationSummary = useMemo(() => {
    if (!fundingSymbol) return null
    if (fundingAllocations.length === 0) return null

    const parts = fundingAllocations.map(({ token, amountBase }) => {
      const amount = formatBaseUnits(amountBase, token.decimals)
      return `${amount} (${getChainLabelFromSlug(token.blockchain)})`
    })

    return parts.join(' + ')
  }, [fundingAllocations, fundingSymbol])

  const preferredDepositTokenId = useMemo(() => {
    if (symbolTokens.length === 0) return null

    // Prefer token IDs that the deposit widget knows about (when provided).
    const depositSymbolTokens =
      depositTokenIdSet.size > 0
        ? symbolTokens.filter((t) => depositTokenIdSet.has(t.id))
        : symbolTokens
    const source = depositSymbolTokens.length
      ? depositSymbolTokens
      : symbolTokens

    if (args.signerChainType === 'near') {
      return source.find((t) => t.blockchain === 'near')?.id ?? source[0].id
    }
    if (args.signerChainType === 'solana') {
      return source.find((t) => t.blockchain === 'sol')?.id ?? source[0].id
    }
    if (args.signerChainType === 'evm') {
      return (
        source.find((t) => t.blockchain !== 'near' && t.blockchain !== 'sol')
          ?.id ?? source[0].id
      )
    }
    return source[0].id
  }, [args.signerChainType, depositTokenIdSet, symbolTokens])

  return {
    canonicalFundingDecimals,
    fundingAllocationSummary,
    fundingAllocations,
    fundingSymbol,
    fundingSymbolOptions,
    hasMixedFundingDecimals,
    hasShortfall,
    intentsUsableFormatted,
    intentsBalanceBaseCanonical,
    intentsMaxSpendAmount,
    isSpendAmountValid,
    isSpendAmountTooPrecise,
    missingIntentsBalanceBaseCanonical,
    missingIntentsBalanceFormatted,
    missingTotalBalanceBaseCanonical,
    missingTotalBalanceFormatted,
    parsedSlippageBps,
    preferredDepositTokenId,
    requestedAmountFormatted,
    reset,
    setFundingSymbol,
    setSlippageBps,
    setSpendAmount,
    slippageBps,
    spendAmount,
    spendAmountBaseCanonical,
    suggestedDepositAmount,
    symbolTokens,
    totalAvailableBaseCanonical,
    totalAvailableFormatted,
    tokenBalances,
    walletAvailableBaseCanonical,
    walletAvailableFormatted,
  }
}
