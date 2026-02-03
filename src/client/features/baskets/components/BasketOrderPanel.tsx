import { useEffect, useMemo, useState } from 'react'
import { useMutation } from '@tanstack/react-query'

import type { QuotePreview } from '@/shared/domain/types'
import type { DepositToken } from '@/client/features/deposit'
import type { ChainType } from '@/client/integrations/wallet'
import { useIntentsBalances } from '@/client/features/portfolio'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { TokenSymbolTabs } from '@/client/ui/components/TokenSymbolTabs'
import { requestConnectWalletOpen } from '@/client/ui/layout/connectWalletEvents'
import { getChainLabelFromSlug } from '@/shared/domain/assetId'
import { decimalToBaseUnits, formatBaseUnits } from '@/shared/domain/units'

type SupportedFundingWalletType = Extract<ChainType, 'near' | 'evm' | 'solana'>

const ALLOWED_FUNDING_SYMBOLS: ReadonlySet<string> = new Set(['USDC', 'USDT'])

function parseSlippageBps(raw: string, fallback: number): number {
  const n = Number(raw)
  if (!Number.isFinite(n)) return fallback
  return Math.max(0, Math.min(2000, Math.trunc(n)))
}

function isAllowedFundingToken(token: DepositToken): boolean {
  return ALLOWED_FUNDING_SYMBOLS.has(token.symbol.trim().toUpperCase())
}

function getWalletTypeLabel(type: SupportedFundingWalletType): string {
  if (type === 'near') return 'NEAR'
  if (type === 'solana') return 'Solana'
  return 'EVM'
}

function isValidSpendAmount(raw: string): boolean {
  const value = raw.trim()
  if (!value) return false
  if (!/^\d+(\.\d+)?$/.test(value)) return false
  return Number(value) > 0
}

function safeParseBaseUnits(raw: string | null | undefined): bigint {
  if (!raw) return 0n
  try {
    return BigInt(raw)
  } catch {
    return 0n
  }
}

export function BasketOrderPanel({
  basketId,
  defaultFundingTokenId,
  defaultSpendAmount,
  defaultSlippageBps,
  onOpenDeposit,
  onOpenConfirm,
}: {
  basketId: string
  defaultFundingTokenId?: string
  defaultSpendAmount: string
  defaultSlippageBps: number
  onOpenDeposit: (prefill: { originAssetId?: string; amount?: string }) => void
  onOpenConfirm: (args: {
    preview: QuotePreview
    fundingToken: DepositToken
    inputs: {
      basketId: string
      spendAmount: string
      slippageBps: number
      signerChainType: SupportedFundingWalletType
      signerAddress: string
      funding:
        | { mode: 'SINGLE'; fundingTokenId: string }
        | {
            mode: 'MULTI'
            allocations: Array<{ fundingTokenId: string; amountBase: string }>
          }
    }
  }) => void
}) {
  const trpc = useTRPC()
  const wallet = useWallet()

  const nearAddress = wallet.statesByChain.near?.address ?? null
  const evmAddress = wallet.statesByChain.evm?.address ?? null
  const solanaAddress = wallet.statesByChain.solana?.address ?? null

  const isExecutionWalletConnected = Boolean(
    nearAddress || evmAddress || solanaAddress,
  )

  const signerChainType = useMemo<SupportedFundingWalletType | null>(() => {
    if (wallet.state.chainType === 'near' && nearAddress) return 'near'
    if (wallet.state.chainType === 'evm' && evmAddress) return 'evm'
    if (wallet.state.chainType === 'solana' && solanaAddress) return 'solana'
    if (nearAddress) return 'near'
    if (evmAddress) return 'evm'
    if (solanaAddress) return 'solana'
    return null
  }, [evmAddress, nearAddress, solanaAddress, wallet.state.chainType])

  const signerWalletState = useMemo(() => {
    if (!signerChainType) return null
    return wallet.statesByChain[signerChainType] ?? null
  }, [signerChainType, wallet.statesByChain])

  const signerAddress = useMemo(() => {
    if (!signerChainType) return null
    if (signerChainType === 'near') return nearAddress
    if (signerChainType === 'evm') return evmAddress
    return solanaAddress
  }, [evmAddress, nearAddress, signerChainType, solanaAddress])

  const intents = useIntentsBalances({ walletState: signerWalletState })

  const allTokens = intents.tokens

  const fundingTokens = useMemo(() => {
    return allTokens.filter(isAllowedFundingToken)
  }, [allTokens])

  const fundingSymbolOptions = useMemo<
    Array<{ symbol: string; icon?: string }>
  >(() => {
    const bySymbol = new Map<string, { icon?: string }>()
    for (const token of fundingTokens) {
      const symbol = token.symbol.trim().toUpperCase()
      if (!symbol) continue
      const prev = bySymbol.get(symbol)
      const icon = token.icon?.trim() || undefined
      if (!prev) {
        bySymbol.set(symbol, { icon })
        continue
      }
      if (!prev.icon && icon) prev.icon = icon
    }

    const out = Array.from(bySymbol.entries()).map(([symbol, meta]) => ({
      symbol,
      icon: meta.icon,
    }))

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

  const [fundingSymbol, setFundingSymbol] = useState<string>('')
  const [spendAmount, setSpendAmount] = useState(defaultSpendAmount)
  const [slippageBps, setSlippageBps] = useState(String(defaultSlippageBps))

  const parsedSlippageBps = useMemo(() => {
    return parseSlippageBps(slippageBps, defaultSlippageBps)
  }, [defaultSlippageBps, slippageBps])

  const previewMutation = useMutation({
    ...trpc.orders.preview.mutationOptions(),
  })

  useEffect(() => {
    setFundingSymbol('')
    setSpendAmount(defaultSpendAmount)
    setSlippageBps(String(defaultSlippageBps))
    previewMutation.reset()
  }, [basketId, defaultSlippageBps, defaultSpendAmount, previewMutation.reset])

  const preferredFundingSymbol = useMemo(() => {
    const preferredFromDefault = defaultFundingTokenId
      ? fundingTokens.find((t) => t.id === defaultFundingTokenId)?.symbol
      : null
    const normalized = preferredFromDefault?.trim().toUpperCase() ?? ''
    if (normalized && availableFundingSymbols.includes(normalized)) {
      return normalized
    }
    return availableFundingSymbols.at(0) ?? ''
  }, [availableFundingSymbols, defaultFundingTokenId, fundingTokens])

  useEffect(() => {
    if (!availableFundingSymbols.length) return
    const selectedExists = fundingSymbol
      ? availableFundingSymbols.includes(fundingSymbol)
      : false
    if (!selectedExists) setFundingSymbol(preferredFundingSymbol)
  }, [availableFundingSymbols, fundingSymbol, preferredFundingSymbol])

  const symbolTokens = useMemo(() => {
    if (!fundingSymbol) return []
    const normalized = fundingSymbol.trim().toUpperCase()
    return fundingTokens.filter(
      (t) => t.symbol.trim().toUpperCase() === normalized,
    )
  }, [fundingSymbol, fundingTokens])

  const fundingDecimals = useMemo(() => {
    return symbolTokens.at(0)?.decimals ?? null
  }, [symbolTokens])

  const hasMixedFundingDecimals = useMemo(() => {
    if (fundingDecimals === null) return false
    return symbolTokens.some((t) => t.decimals !== fundingDecimals)
  }, [fundingDecimals, symbolTokens])

  const tokenBalances = useMemo(() => {
    const out = symbolTokens.map((t) => ({
      token: t,
      balanceBase: safeParseBaseUnits(intents.balancesByTokenId[t.id]),
    }))
    out.sort((a, b) => {
      if (a.balanceBase === b.balanceBase) {
        return a.token.id.localeCompare(b.token.id)
      }
      return a.balanceBase > b.balanceBase ? -1 : 1
    })
    return out
  }, [intents.balancesByTokenId, symbolTokens])

  const intentsBalanceBaseUnits = useMemo(() => {
    if (fundingDecimals === null) return null
    if (!intents.intentsAccountId) return null
    if (intents.isLoading || intents.errorMessage) return null
    if (hasMixedFundingDecimals) return null

    return tokenBalances.reduce((sum, t) => sum + t.balanceBase, 0n)
  }, [
    fundingDecimals,
    hasMixedFundingDecimals,
    intents.errorMessage,
    intents.intentsAccountId,
    intents.isLoading,
    tokenBalances,
  ])

  const intentsMaxSpendAmount = useMemo(() => {
    if (fundingDecimals === null) return null
    if (intentsBalanceBaseUnits === null) return null
    return formatBaseUnits(intentsBalanceBaseUnits, fundingDecimals)
  }, [fundingDecimals, intentsBalanceBaseUnits])

  const spendAmountBaseUnits = useMemo(() => {
    if (fundingDecimals === null) return null
    if (!isValidSpendAmount(spendAmount)) return null
    try {
      return decimalToBaseUnits(spendAmount, fundingDecimals)
    } catch {
      return null
    }
  }, [fundingDecimals, spendAmount])

  const missingIntentsBalanceBaseUnits = useMemo(() => {
    if (spendAmountBaseUnits === null) return null
    if (intentsBalanceBaseUnits === null) return null
    return spendAmountBaseUnits > intentsBalanceBaseUnits
      ? spendAmountBaseUnits - intentsBalanceBaseUnits
      : 0n
  }, [intentsBalanceBaseUnits, spendAmountBaseUnits])

  const missingIntentsBalanceFormatted = useMemo(() => {
    if (fundingDecimals === null) return null
    if (missingIntentsBalanceBaseUnits === null) return null
    if (missingIntentsBalanceBaseUnits <= 0n) return null
    return formatBaseUnits(missingIntentsBalanceBaseUnits, fundingDecimals)
  }, [fundingDecimals, missingIntentsBalanceBaseUnits])

  const suggestedDepositAmount = useMemo(() => {
    if (!fundingSymbol) return null
    if (fundingDecimals === null) return null
    if (!spendAmount || !isValidSpendAmount(spendAmount)) return null
    if (!intents.intentsAccountId) return spendAmount
    if (missingIntentsBalanceBaseUnits === null) return spendAmount
    if (missingIntentsBalanceBaseUnits <= 0n) return spendAmount
    return formatBaseUnits(missingIntentsBalanceBaseUnits, fundingDecimals)
  }, [
    fundingDecimals,
    fundingSymbol,
    intents.intentsAccountId,
    missingIntentsBalanceBaseUnits,
    spendAmount,
  ])

  const fundingAllocations = useMemo(() => {
    if (!fundingSymbol) return []
    if (fundingDecimals === null) return []
    if (spendAmountBaseUnits === null) return []
    if (hasMixedFundingDecimals) return []

    let remaining = spendAmountBaseUnits
    const out: Array<{ token: DepositToken; amountBase: bigint }> = []
    for (const entry of tokenBalances) {
      if (remaining <= 0n) break
      if (entry.balanceBase <= 0n) continue
      const useBase =
        entry.balanceBase >= remaining ? remaining : entry.balanceBase
      if (useBase <= 0n) continue
      out.push({ token: entry.token, amountBase: useBase })
      remaining -= useBase
    }
    return out
  }, [
    fundingDecimals,
    fundingSymbol,
    hasMixedFundingDecimals,
    spendAmountBaseUnits,
    tokenBalances,
  ])

  const fundingAllocationSummary = useMemo(() => {
    if (!fundingSymbol) return null
    if (fundingDecimals === null) return null
    if (fundingAllocations.length === 0) return null

    const parts = fundingAllocations.map(({ token, amountBase }) => {
      const amount = formatBaseUnits(amountBase, fundingDecimals)
      return `${amount} (${getChainLabelFromSlug(token.blockchain)})`
    })

    return parts.join(' + ')
  }, [fundingAllocations, fundingDecimals, fundingSymbol])

  const preferredDepositTokenId = useMemo(() => {
    if (symbolTokens.length === 0) return null
    if (signerChainType === 'near') {
      return (
        symbolTokens.find((t) => t.blockchain === 'near')?.id ??
        symbolTokens[0].id
      )
    }
    if (signerChainType === 'solana') {
      return (
        symbolTokens.find((t) => t.blockchain === 'sol')?.id ??
        symbolTokens[0].id
      )
    }
    if (signerChainType === 'evm') {
      return (
        symbolTokens.find(
          (t) => t.blockchain !== 'near' && t.blockchain !== 'sol',
        )?.id ?? symbolTokens[0].id
      )
    }
    return symbolTokens[0].id
  }, [signerChainType, symbolTokens])

  const canReview =
    Boolean(fundingSymbol) &&
    Boolean(signerChainType) &&
    Boolean(signerAddress) &&
    Boolean(intents.intentsAccountId) &&
    Boolean(intentsBalanceBaseUnits !== null) &&
    !hasMixedFundingDecimals &&
    fundingAllocations.length > 0 &&
    isValidSpendAmount(spendAmount) &&
    missingIntentsBalanceBaseUnits === 0n

  return (
    <section className="t-panel relative">
      <h2 className="t-panel-title">ORDER</h2>

      <div className="mt-4 grid gap-3 text-t10">
        <label className="flex flex-col gap-1">
          <span className="font-bold">Funding asset</span>
          <div className="flex items-center gap-2">
            {fundingSymbolOptions.length === 0 ? (
              <div className="t-input text-muted">No funding assets</div>
            ) : (
              <TokenSymbolTabs
                value={fundingSymbol}
                options={fundingSymbolOptions}
                onChange={(next) => {
                  setFundingSymbol(next)
                  previewMutation.reset()
                }}
                testId="basket-funding-symbol"
              />
            )}
          </div>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-bold">Spend amount</span>
          <div className="flex gap-2">
            <input
              className="t-input min-w-0 flex-1"
              value={spendAmount}
              onChange={(e) => setSpendAmount(e.target.value)}
              placeholder="e.g. 100"
              inputMode="decimal"
            />
            <button
              type="button"
              disabled={
                !intentsMaxSpendAmount ||
                intents.isLoading ||
                Boolean(intents.errorMessage)
              }
              onClick={() =>
                setSpendAmount(intentsMaxSpendAmount ?? spendAmount)
              }
              className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
              title={
                signerChainType
                  ? signerAddress
                    ? 'Use your full Intents balance'
                    : `Connect your ${getWalletTypeLabel(
                        signerChainType,
                      )} wallet to use MAX`
                  : 'Connect a supported wallet to use MAX'
              }
            >
              MAX
            </button>
          </div>

          {!signerChainType || !signerAddress ? (
            <div className="text-t9 text-muted">
              Connect an EVM, Solana, or NEAR wallet to view balances.
            </div>
          ) : (
            <div className="space-y-1 text-t9 text-muted">
              {intents.isLoading ? (
                <div>Fetching Intents balances…</div>
              ) : intents.errorMessage ? (
                <div className="text-red-700">Intents balances unavailable</div>
              ) : hasMixedFundingDecimals ? (
                <div className="text-red-700">
                  Mixed token decimals detected for {fundingSymbol}. Please
                  contact support.
                </div>
              ) : intentsMaxSpendAmount ? (
                <div className="flex items-center justify-between gap-3">
                  <div>
                    Intents:{' '}
                    <span className="font-mono tabular-nums">
                      {intentsMaxSpendAmount}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="t-btn"
                    onClick={() => void intents.refetch()}
                    disabled={intents.isLoading}
                  >
                    Refresh
                  </button>
                </div>
              ) : null}

              {!intents.isLoading && !intents.errorMessage && fundingSymbol ? (
                <div className="space-y-1">
                  {tokenBalances.map(({ token, balanceBase }) => {
                    if (balanceBase <= 0n) return null
                    const formatted =
                      fundingDecimals === null
                        ? null
                        : formatBaseUnits(balanceBase, fundingDecimals)
                    if (!formatted) return null
                    return (
                      <div
                        key={token.id}
                        className="flex items-center justify-between gap-3"
                      >
                        <div>{getChainLabelFromSlug(token.blockchain)}:</div>
                        <div className="font-mono tabular-nums">
                          {formatted}
                        </div>
                      </div>
                    )
                  })}

                  {fundingAllocationSummary &&
                  isValidSpendAmount(spendAmount) ? (
                    <div>
                      Will use:{' '}
                      <span className="font-mono tabular-nums">
                        {fundingAllocationSummary}
                      </span>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          )}
        </label>

        {missingIntentsBalanceFormatted ? (
          <div className="t-panel">
            Deposit at least{' '}
            <span className="font-mono tabular-nums">
              {missingIntentsBalanceFormatted}
            </span>{' '}
            {fundingSymbol} into your Intents account to execute.
          </div>
        ) : null}

        <details className="border border-ink bg-paper p-2 text-t10">
          <summary className="cursor-pointer select-none font-bold">
            Advanced
          </summary>
          <div className="mt-3 grid gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-bold">Slippage (bps)</span>
              <input
                className="t-input"
                value={slippageBps}
                onChange={(e) => setSlippageBps(e.target.value)}
                placeholder="e.g. 50"
                inputMode="numeric"
              />
            </label>
          </div>
        </details>

        <div className="flex flex-wrap gap-3 pt-1">
          <button
            type="button"
            disabled={!fundingSymbol}
            onClick={() =>
              onOpenDeposit({
                originAssetId: preferredDepositTokenId ?? undefined,
                amount: suggestedDepositAmount ?? spendAmount,
              })
            }
            className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
          >
            Deposit
          </button>

          <button
            type="button"
            disabled={!canReview || previewMutation.isPending}
            onClick={() => {
              if (!signerChainType) return
              if (!signerAddress) return
              if (!intents.intentsAccountId) return
              if (fundingAllocations.length === 0) return

              previewMutation.mutate(
                {
                  basketId,
                  funding: {
                    mode: 'MULTI',
                    allocations: fundingAllocations.map((a) => ({
                      fundingTokenId: a.token.id,
                      amountBase: a.amountBase.toString(),
                    })),
                  },
                  spendAmount,
                  slippageBps: parsedSlippageBps,
                  intentsAccountId: intents.intentsAccountId,
                  depositType: 'INTENTS',
                },
                {
                  onSuccess: (preview) => {
                    const fundingToken =
                      symbolTokens.find((t) => t.icon) ?? symbolTokens.at(0)
                    if (!fundingToken) return

                    onOpenConfirm({
                      preview,
                      fundingToken,
                      inputs: {
                        basketId,
                        spendAmount,
                        slippageBps: parsedSlippageBps,
                        signerChainType,
                        signerAddress,
                        funding: {
                          mode: 'MULTI',
                          allocations: fundingAllocations.map((a) => ({
                            fundingTokenId: a.token.id,
                            amountBase: a.amountBase.toString(),
                          })),
                        },
                      },
                    })
                  },
                },
              )
            }}
            className="t-btn t-btn-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            {previewMutation.isPending ? 'Reviewing…' : 'Review'}
          </button>
        </div>

        {previewMutation.error ? (
          <div className="t-panel text-red-700">
            {previewMutation.error.message}
          </div>
        ) : null}

        {!fundingSymbol ? (
          <div className="text-t9 text-muted">
            Select a funding asset to continue.
          </div>
        ) : !signerChainType ? (
          <div className="t-panel text-red-700">
            Connect an EVM, Solana, or NEAR wallet to review.
          </div>
        ) : !signerAddress ? (
          <div className="t-panel text-red-700">
            Connect your {getWalletTypeLabel(signerChainType)} wallet to review.
          </div>
        ) : hasMixedFundingDecimals ? (
          <div className="t-panel text-red-700">
            Mixed token decimals detected for {fundingSymbol}. Please contact
            support.
          </div>
        ) : !isValidSpendAmount(spendAmount) ? (
          <div className="t-panel text-red-700">
            Enter a valid spend amount.
          </div>
        ) : !intents.intentsAccountId ? (
          <div className="t-panel text-red-700">
            Connect your {getWalletTypeLabel(signerChainType)} wallet to review.
          </div>
        ) : missingIntentsBalanceFormatted ? (
          <div className="t-panel text-red-700">
            Deposit {missingIntentsBalanceFormatted} {fundingSymbol} to your
            Intents account before reviewing.
          </div>
        ) : null}
      </div>

      {!isExecutionWalletConnected ? (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-paper/95 p-3">
          <div className="w-full max-w-md border border-ink bg-paper p-3 text-t10">
            <div className="font-bold">
              Connect an EVM, Solana, or NEAR wallet
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="t-btn t-btn-primary"
                onClick={() => {
                  if (typeof window !== 'undefined') {
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                  }
                  requestConnectWalletOpen()
                }}
              >
                SIGN IN
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  )
}
