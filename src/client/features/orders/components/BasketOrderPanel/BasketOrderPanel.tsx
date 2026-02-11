import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { BasketAmountInput } from './BasketAmountInput'
import type { ReactNode } from 'react'

import type { QuotePreview } from '@/shared/domain/types'
import type { DepositToken } from '@/client/features/deposit'
import type { SupportedFundingWalletType } from '@/client/features/orders/types'
import { useFundingTokenBalance } from '@/client/features/baskets/hooks/useFundingTokenBalance'
import { useBasketOrderFormState } from '@/client/features/orders/hooks/useBasketOrderFormState'
import { useIntentsBalances } from '@/client/features/portfolio'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { TokenSymbolTabs } from '@/client/ui/components/TokenSymbolTabs'
import { Address } from '@/client/ui/components/Address'
import {
  getChainAbbrFromSlug,
  getChainIconSrcFromSlug,
} from '@/client/ui/lib/chainDisplay'
import { requestConnectWalletOpen } from '@/client/ui/layout/connectWalletEvents'
import { getChainLabelFromSlug } from '@/shared/domain/assetId'
import {
  convertBaseUnits,
  decimalToBaseUnits,
  formatBaseUnits,
} from '@/shared/domain/units'

const SIGNER_STORAGE_KEY = 'boringcompany:orderSigner'

function isSupportedSignerType(
  value: unknown,
): value is SupportedFundingWalletType {
  return (
    value === 'near' ||
    value === 'evm' ||
    value === 'solana' ||
    value === 'webauthn'
  )
}

function InfoTooltip({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  const id = useId()

  return (
    <span className="group relative inline-flex">
      <button
        type="button"
        aria-label={label}
        aria-describedby={id}
        className={[
          'border border-ink bg-paper px-1 py-0.5 text-t9 font-bold leading-none text-muted',
          'focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ink',
          'hover:text-ink',
        ].join(' ')}
      >
        (i)
      </button>
      <div
        id={id}
        role="tooltip"
        className={[
          'pointer-events-none absolute right-0 top-full z-30 mt-1 w-max max-w-[260px] border border-ink bg-paper p-2 text-t9 text-ink opacity-0',
          'group-hover:pointer-events-auto group-hover:opacity-100',
          'group-focus-within:pointer-events-auto group-focus-within:opacity-100',
        ].join(' ')}
      >
        {children}
      </div>
    </span>
  )
}

function getWalletTypeLabel(type: SupportedFundingWalletType): string {
  if (type === 'near') return 'NEAR'
  if (type === 'solana') return 'SOLANA'
  if (type === 'webauthn') return 'PASSKEY'
  return 'EVM'
}

function CopyButton({
  value,
  label,
}: {
  value: string | null | undefined
  label: string
}) {
  const [copied, setCopied] = useState(false)
  const timeoutRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        window.clearTimeout(timeoutRef.current)
        timeoutRef.current = null
      }
    }
  }, [])

  return (
    <button
      type="button"
      className="t-btn"
      disabled={!value}
      title={copied ? 'Copied' : label}
      onClick={() => {
        const raw = value?.trim() ?? ''
        if (!raw) return
        void (async () => {
          try {
            await navigator.clipboard.writeText(raw)
            setCopied(true)
            if (timeoutRef.current) {
              window.clearTimeout(timeoutRef.current)
            }
            timeoutRef.current = window.setTimeout(() => {
              setCopied(false)
              timeoutRef.current = null
            }, 1200)
          } catch {
            // no-op
          }
        })()
      }}
    >
      {copied ? 'COPIED' : 'COPY'}
    </button>
  )
}

type StatusTone = 'muted' | 'error'

function StatusBanner({
  tone,
  children,
}: {
  tone: StatusTone
  children: ReactNode
}) {
  return (
    <div
      className={[
        't-panel text-t9',
        tone === 'error' ? 'text-red-700' : 'text-muted',
      ].join(' ')}
    >
      {children}
    </div>
  )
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
  const spendAmountInputId = useId()
  const [isRefreshing, setIsRefreshing] = useState(false)
  const refreshLiveRef = useRef(true)

  useEffect(() => {
    return () => {
      refreshLiveRef.current = false
    }
  }, [])

  const nearAddress = wallet.statesByChain.near?.address ?? null
  const evmAddress = wallet.statesByChain.evm?.address ?? null
  const solanaAddress = wallet.statesByChain.solana?.address ?? null
  const webauthnAddress = wallet.statesByChain.webauthn?.address ?? null

  const connectedSigners = useMemo(() => {
    const out: Array<SupportedFundingWalletType> = []
    if (nearAddress) out.push('near')
    if (evmAddress) out.push('evm')
    if (solanaAddress) out.push('solana')
    if (webauthnAddress) out.push('webauthn')
    return out
  }, [evmAddress, nearAddress, solanaAddress, webauthnAddress])

  const isExecutionWalletConnected = connectedSigners.length > 0

  const [signerPreference, setSignerPreference] =
    useState<SupportedFundingWalletType | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      const stored = localStorage.getItem(SIGNER_STORAGE_KEY)
      if (isSupportedSignerType(stored)) {
        setSignerPreference(stored)
      }
    } catch {
      // no-op
    }
  }, [])

  const setSignerPreferenceSafe = useCallback(
    (next: SupportedFundingWalletType) => {
      setSignerPreference(next)
      try {
        localStorage.setItem(SIGNER_STORAGE_KEY, next)
      } catch {
        // no-op
      }
    },
    [],
  )

  const signerChainType = useMemo<SupportedFundingWalletType | null>(() => {
    if (signerPreference) {
      if (signerPreference === 'near' && nearAddress) return 'near'
      if (signerPreference === 'evm' && evmAddress) return 'evm'
      if (signerPreference === 'solana' && solanaAddress) return 'solana'
      if (signerPreference === 'webauthn' && webauthnAddress) return 'webauthn'
    }

    const active = wallet.state.chainType
    if (active === 'near' && nearAddress) return 'near'
    if (active === 'evm' && evmAddress) return 'evm'
    if (active === 'solana' && solanaAddress) return 'solana'
    if (active === 'webauthn' && webauthnAddress) return 'webauthn'

    if (nearAddress) return 'near'
    if (evmAddress) return 'evm'
    if (solanaAddress) return 'solana'
    if (webauthnAddress) return 'webauthn'

    return null
  }, [
    evmAddress,
    nearAddress,
    signerPreference,
    solanaAddress,
    wallet.state.chainType,
    webauthnAddress,
  ])

  const signerWalletState = useMemo(() => {
    if (!signerChainType) return null
    return wallet.statesByChain[signerChainType] ?? null
  }, [signerChainType, wallet.statesByChain])

  const signerAddress = useMemo(() => {
    if (!signerChainType) return null
    if (signerChainType === 'near') return nearAddress
    if (signerChainType === 'evm') return evmAddress
    if (signerChainType === 'solana') return solanaAddress
    return webauthnAddress
  }, [evmAddress, nearAddress, signerChainType, solanaAddress, webauthnAddress])

  const signerDisplayAddress =
    signerWalletState?.displayAddress ?? signerWalletState?.address ?? null

  const depositTokensQuery = useQuery(trpc.deposit.tokens.queryOptions())
  const depositTokens = (depositTokensQuery.data ?? []) as Array<DepositToken>
  const depositTokenIds = useMemo(() => {
    return depositTokens.map((t) => t.id).filter(Boolean)
  }, [depositTokens])

  const intents = useIntentsBalances({
    walletState: signerWalletState,
    additionalTokenIds: depositTokenIds,
    tokenSource: 'owned',
  })

  const form = useBasketOrderFormState({
    tokens: intents.tokens,
    balancesByTokenId: intents.balancesByTokenId,
    depositTokenIds,
    defaultFundingTokenId,
    defaultSpendAmount,
    defaultSlippageBps,
    signerChainType,
    intentsAccountId: intents.intentsAccountId,
    intentsIsLoading: intents.isLoading,
    intentsErrorMessage: intents.errorMessage,
  })

  const previewMutation = useMutation({
    ...trpc.orders.preview.mutationOptions(),
  })

  const canonicalFundingDecimals = form.canonicalFundingDecimals
  const positiveTokenBalances = form.tokenBalances.filter(
    (b) => b.balanceBaseNative > 0n,
  )
  const selectedFundingWalletToken = useMemo(() => {
    if (form.symbolTokens.length === 0) return null
    if (form.preferredDepositTokenId) {
      const preferred = form.symbolTokens.find(
        (t) => t.id === form.preferredDepositTokenId,
      )
      if (preferred) return preferred
    }
    return form.symbolTokens[0] ?? null
  }, [form.preferredDepositTokenId, form.symbolTokens])
  const walletFundingBalance = useFundingTokenBalance({
    token: selectedFundingWalletToken,
  })
  const walletBalanceBaseCanonical = useMemo(() => {
    if (canonicalFundingDecimals === null) return 0n
    if (!selectedFundingWalletToken) return 0n

    const maxSpendAmount = walletFundingBalance.maxSpendAmount?.trim()
    if (!maxSpendAmount) return 0n

    try {
      const maxSpendAmountBaseNative = decimalToBaseUnits(
        maxSpendAmount,
        selectedFundingWalletToken.decimals,
      )
      return convertBaseUnits(
        maxSpendAmountBaseNative,
        selectedFundingWalletToken.decimals,
        canonicalFundingDecimals,
      )
    } catch {
      return 0n
    }
  }, [
    canonicalFundingDecimals,
    selectedFundingWalletToken,
    walletFundingBalance.maxSpendAmount,
  ])

  useEffect(() => {
    form.reset()
    previewMutation.reset()
  }, [
    basketId,
    defaultSlippageBps,
    defaultSpendAmount,
    form.reset,
    previewMutation.reset,
  ])

  const spendPresets = useMemo(() => {
    if (canonicalFundingDecimals === null) return null
    if (form.intentsBalanceBaseCanonical === null) return null

    const base = form.intentsBalanceBaseCanonical + walletBalanceBaseCanonical
    const fmt = (pct: bigint) =>
      formatBaseUnits((base * pct) / 100n, canonicalFundingDecimals)

    return {
      pct25: fmt(25n),
      pct50: fmt(50n),
      max: formatBaseUnits(base, canonicalFundingDecimals),
    }
  }, [
    canonicalFundingDecimals,
    form.intentsBalanceBaseCanonical,
    walletBalanceBaseCanonical,
  ])

  const canReview =
    Boolean(form.fundingSymbol) &&
    Boolean(signerChainType) &&
    Boolean(signerAddress) &&
    Boolean(intents.intentsAccountId) &&
    Boolean(form.intentsBalanceBaseCanonical !== null) &&
    form.fundingAllocations.length > 0 &&
    form.isSpendAmountValid &&
    form.missingIntentsBalanceBaseCanonical === 0n

  const status = useMemo((): { tone: StatusTone; message: ReactNode } => {
    if (!form.fundingSymbol) {
      return { tone: 'muted', message: <>Next: select a funding asset.</> }
    }

    if (!signerChainType) {
      return {
        tone: 'error',
        message: <>Next: connect an EVM, Solana, NEAR, or Passkey wallet.</>,
      }
    }

    if (!signerAddress) {
      return {
        tone: 'error',
        message: (
          <>Next: connect your {getWalletTypeLabel(signerChainType)} wallet.</>
        ),
      }
    }

    if (intents.isLoading) {
      return { tone: 'muted', message: <>Next: fetching Intents balances…</> }
    }

    if (intents.errorMessage) {
      return {
        tone: 'error',
        message: <>Next: balances unavailable. Try Refresh or reconnect.</>,
      }
    }

    if (form.isSpendAmountTooPrecise) {
      return {
        tone: 'error',
        message: (
          <>
            Next: max decimal places for {form.fundingSymbol} is{' '}
            {form.canonicalFundingDecimals ?? 0}.
          </>
        ),
      }
    }

    if (!form.isSpendAmountValid) {
      return { tone: 'error', message: <>Next: enter a valid spend amount.</> }
    }

    if (!intents.intentsAccountId) {
      return {
        tone: 'error',
        message: (
          <>
            Next: connect your {getWalletTypeLabel(signerChainType)} wallet to
            derive an Intents account.
          </>
        ),
      }
    }

    if (form.missingIntentsBalanceFormatted) {
      return {
        tone: 'error',
        message: (
          <>
            Next: deposit{' '}
            <span className="font-mono tabular-nums">
              {form.missingIntentsBalanceFormatted}
            </span>{' '}
            {form.fundingSymbol} into Intents to execute.
          </>
        ),
      }
    }

    if (previewMutation.error) {
      return {
        tone: 'error',
        message: <>Quote preview failed: {previewMutation.error.message}</>,
      }
    }

    if (previewMutation.isPending) {
      return { tone: 'muted', message: <>Next: fetching quote preview…</> }
    }

    return { tone: 'muted', message: <>Ready to review quote.</> }
  }, [
    form.canonicalFundingDecimals,
    form.fundingSymbol,
    form.isSpendAmountTooPrecise,
    form.isSpendAmountValid,
    form.missingIntentsBalanceFormatted,
    intents.errorMessage,
    intents.intentsAccountId,
    intents.isLoading,
    previewMutation.error,
    previewMutation.isPending,
    signerAddress,
    signerChainType,
  ])

  return (
    <section className="t-panel relative">
      <h2 className="t-panel-title">ORDER</h2>
      <div className="mt-1 text-t9 text-muted">
        Fund from Intents. Auto-split across chains.
      </div>

      <div className="mt-4 grid gap-6 text-t10">
        <section>
          <div className="flex items-baseline justify-between gap-3">
            <div className="t-panel-title">FUNDING</div>
            <button
              type="button"
              className="t-btn inline-flex items-center justify-center"
              disabled={intents.isLoading || isRefreshing}
              onClick={() => {
                if (isRefreshing) return
                setIsRefreshing(true)
                void (async () => {
                  try {
                    await Promise.all([
                      depositTokensQuery.refetch(),
                      intents.refetch(),
                    ])
                  } finally {
                    if (refreshLiveRef.current) {
                      setIsRefreshing(false)
                    }
                  }
                })()
              }}
              title="Refresh deposit tokens + Intents balances"
              aria-label="Refresh"
            >
              <RefreshCw
                className={[
                  'h-4 w-4',
                  intents.isLoading || isRefreshing ? 'animate-spin' : '',
                ].join(' ')}
                aria-hidden="true"
              />
              <span className="sr-only">Refresh</span>
            </button>
          </div>

          <div className="mt-3 grid gap-3">
            <div>
              <div className="t-panel focus-within:outline focus-within:outline-1 focus-within:outline-offset-2 focus-within:outline-ink">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
                  <BasketAmountInput
                    id={spendAmountInputId}
                    value={form.spendAmount}
                    onChange={(e) => {
                      form.setSpendAmount(e.target.value)
                      previewMutation.reset()
                    }}
                    placeholder="100"
                    inputMode="decimal"
                    aria-label="Spend amount"
                  />

                  <div
                    className="flex items-center justify-end sm:justify-start"
                    role="group"
                    aria-label="Funding asset"
                  >
                    {form.fundingSymbolOptions.length === 0 ? (
                      <div className="t-input text-muted">
                        No funding assets
                      </div>
                    ) : (
                      <TokenSymbolTabs
                        value={form.fundingSymbol}
                        options={form.fundingSymbolOptions}
                        onChange={(next) => {
                          form.setFundingSymbol(next)
                          previewMutation.reset()
                        }}
                        testId="basket-funding-symbol"
                      />
                    )}
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-t9 text-muted">
                    <div>
                      Usable:{' '}
                      <span className="font-mono tabular-nums text-ink">
                        {form.intentsMaxSpendAmount ?? '—'}
                      </span>
                    </div>
                    <div>
                      Requested:{' '}
                      <span className="font-mono tabular-nums text-ink">
                        {form.spendAmount.trim() || '—'}
                      </span>
                    </div>
                    <div>
                      Shortfall:{' '}
                      <span className="font-mono tabular-nums text-ink">
                        {form.missingIntentsBalanceFormatted ?? '0'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="t-btn"
                      disabled={
                        !spendPresets?.pct25 ||
                        intents.isLoading ||
                        Boolean(intents.errorMessage)
                      }
                      onClick={() => {
                        form.setSpendAmount(
                          spendPresets?.pct25 ?? form.spendAmount,
                        )
                        previewMutation.reset()
                      }}
                      title="Set spend to 25% of Intents + wallet balance"
                    >
                      25%
                    </button>

                    <button
                      type="button"
                      className="t-btn"
                      disabled={
                        !spendPresets?.pct50 ||
                        intents.isLoading ||
                        Boolean(intents.errorMessage)
                      }
                      onClick={() => {
                        form.setSpendAmount(
                          spendPresets?.pct50 ?? form.spendAmount,
                        )
                        previewMutation.reset()
                      }}
                      title="Set spend to 50% of Intents + wallet balance"
                    >
                      50%
                    </button>

                    <button
                      type="button"
                      disabled={
                        !spendPresets?.max ||
                        intents.isLoading ||
                        Boolean(intents.errorMessage)
                      }
                      onClick={() => {
                        form.setSpendAmount(
                          spendPresets?.max ?? form.spendAmount,
                        )
                        previewMutation.reset()
                      }}
                      className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
                      title="Use your full Intents + wallet balance"
                    >
                      MAX
                    </button>

                    <button
                      type="button"
                      disabled={!form.fundingSymbol}
                      onClick={() =>
                        onOpenDeposit({
                          originAssetId:
                            form.preferredDepositTokenId ?? undefined,
                          amount:
                            form.suggestedDepositAmount ??
                            form.spendAmount.trim(),
                        })
                      }
                      className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {form.missingIntentsBalanceFormatted && form.fundingSymbol
                        ? `Deposit ${form.missingIntentsBalanceFormatted} ${form.fundingSymbol}`
                        : 'Deposit'}
                    </button>
                  </div>
                </div>

                {form.isSpendAmountTooPrecise ? (
                  <div className="mt-2 text-t9 text-red-700">
                    Max decimal places for {form.fundingSymbol} is{' '}
                    {form.canonicalFundingDecimals ?? 0} (minimum across
                    chains).
                  </div>
                ) : null}
              </div>
            </div>

            {form.fundingAllocationSummary ? (
              <div className="text-t9">
                Will use:{' '}
                <span className="font-mono tabular-nums">
                  {form.fundingAllocationSummary}
                </span>
              </div>
            ) : null}

            <details className="text-t10">
              <summary className="t-link cursor-pointer select-none font-bold focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ink">
                Signer
              </summary>

              {connectedSigners.length > 1 ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {connectedSigners.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={[
                        't-btn',
                        t === signerChainType ? 't-btn-primary' : '',
                      ].join(' ')}
                      onClick={() => {
                        setSignerPreferenceSafe(t)
                        previewMutation.reset()
                      }}
                    >
                      {getWalletTypeLabel(t)}
                    </button>
                  ))}
                </div>
              ) : signerChainType ? (
                <div className="mt-2 text-t9 text-muted">
                  Using:{' '}
                  <span className="font-bold">
                    {getWalletTypeLabel(signerChainType)}
                  </span>
                </div>
              ) : null}

              <div className="mt-3 grid gap-2 text-t9">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold">Wallet</span>
                  <span className="flex items-center gap-2">
                    <Address address={signerDisplayAddress} />
                    <CopyButton
                      value={signerAddress}
                      label="Copy wallet address"
                    />
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold">Intents</span>
                  <span className="flex items-center gap-2">
                    <Address address={intents.intentsAccountId} />
                    <CopyButton
                      value={intents.intentsAccountId}
                      label="Copy Intents account"
                    />
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold">Balances</span>
                  <span className="text-muted">
                    {intents.isLoading
                      ? 'FETCHING…'
                      : intents.errorMessage
                        ? 'UNAVAILABLE'
                        : 'READY'}
                  </span>
                </div>
              </div>
            </details>

            <details className="text-t10">
              <summary className="t-link cursor-pointer select-none font-bold focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ink">
                Sources &amp; per-chain balances
              </summary>

              {!signerChainType || !signerAddress ? (
                <div className="mt-2 text-t9 text-muted">
                  Connect an EVM, Solana, NEAR, or Passkey wallet to view
                  balances.
                </div>
              ) : intents.isLoading ? (
                <div className="mt-2 text-t9 text-muted">
                  Fetching Intents balances…
                </div>
              ) : intents.errorMessage ? (
                <div className="mt-2 text-t9 text-red-700">
                  Intents balances unavailable
                </div>
              ) : !form.fundingSymbol || canonicalFundingDecimals === null ? (
                <div className="mt-2 text-t9 text-muted">
                  Select a funding asset to view sources.
                </div>
              ) : (
                <div className="mt-3 space-y-2">
                  <div className="w-full border border-ink bg-paper text-t9">
                    <div className="flex items-center justify-between gap-3 border-b border-ink px-2 py-1 font-bold uppercase tracking-wide text-muted">
                      <div>Chain</div>
                      <div className="font-mono">Usable/Balance</div>
                    </div>

                    {positiveTokenBalances.length === 0 ? (
                      <div className="px-2 py-1 text-muted">
                        No balance on any chain.
                      </div>
                    ) : (
                      positiveTokenBalances.map(
                        ({
                          token,
                          balanceBaseNative,
                          balanceBaseCanonical,
                        }) => {
                          const chainLabel = getChainLabelFromSlug(
                            token.blockchain,
                          )
                          const chainAbbr = getChainAbbrFromSlug(
                            token.blockchain,
                          )
                          const iconSrc = getChainIconSrcFromSlug(
                            token.blockchain,
                            {
                              fallback:
                                '/static/icons/wallets/wallet-connect.svg',
                            },
                          )

                          const usableFormatted = formatBaseUnits(
                            balanceBaseCanonical,
                            canonicalFundingDecimals,
                          )
                          const balanceFormatted = formatBaseUnits(
                            balanceBaseNative,
                            token.decimals,
                          )

                          return (
                            <div
                              key={token.id}
                              className="flex items-center justify-between gap-3 border-b border-ink px-2 py-1 last:border-b-0"
                            >
                              <div
                                className="flex min-w-0 items-center gap-2"
                                title={chainLabel}
                              >
                                {iconSrc ? (
                                  <img
                                    src={iconSrc}
                                    alt=""
                                    className="h-4 w-4 object-contain"
                                  />
                                ) : null}
                                <span className="truncate font-bold uppercase tracking-wide">
                                  {chainAbbr}
                                </span>
                              </div>

                              <div className="flex items-center justify-end gap-1">
                                <span className="font-mono tabular-nums">
                                  {usableFormatted}/{balanceFormatted}
                                </span>
                                <InfoTooltip
                                  label={`Details for ${chainLabel}`}
                                >
                                  <div className="grid gap-1">
                                    <div className="font-bold">
                                      {chainLabel}
                                    </div>
                                    <div className="flex items-center justify-between gap-4">
                                      <span className="text-muted">
                                        Decimals
                                      </span>
                                      <span className="font-mono tabular-nums">
                                        {token.decimals}
                                      </span>
                                    </div>
                                    <div className="flex items-center justify-between gap-4">
                                      <span className="text-muted">
                                        Balance
                                      </span>
                                      <span className="font-mono tabular-nums">
                                        {balanceFormatted}
                                      </span>
                                    </div>
                                    <div className="flex items-center justify-between gap-4">
                                      <span className="text-muted">Usable</span>
                                      <span className="font-mono tabular-nums">
                                        {usableFormatted}
                                      </span>
                                    </div>
                                    <div className="mt-1 text-muted">
                                      Usable uses {canonicalFundingDecimals} dp
                                      (min across chains).
                                    </div>
                                  </div>
                                </InfoTooltip>
                              </div>
                            </div>
                          )
                        },
                      )
                    )}
                  </div>

                  {form.hasMixedFundingDecimals ? (
                    <div className="text-t9 text-muted">
                      Totals and allocations use {canonicalFundingDecimals}{' '}
                      decimals (minimum across chains). “Usable” amounts are
                      rounded down per chain.
                    </div>
                  ) : null}
                </div>
              )}
            </details>

            <details className="text-t10">
              <summary className="t-link cursor-pointer select-none font-bold focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ink">
                Advanced
              </summary>
              <div className="mt-3 grid gap-3">
                <label className="flex flex-col gap-1">
                  <span className="font-bold">Slippage (bps)</span>
                  <input
                    className="t-input"
                    value={form.slippageBps}
                    onChange={(e) => {
                      form.setSlippageBps(e.target.value)
                      previewMutation.reset()
                    }}
                    placeholder="50"
                    inputMode="numeric"
                  />
                  <div className="text-t9 text-muted">
                    Higher slippage increases execution chance but may worsen
                    price.
                  </div>
                </label>
              </div>
            </details>
          </div>
        </section>

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            className="t-btn t-btn-primary disabled:cursor-not-allowed disabled:opacity-50"
            disabled={
              previewMutation.isPending ||
              (!form.missingIntentsBalanceFormatted && !canReview)
            }
            onClick={() => {
              if (!form.fundingSymbol) return

              if (form.missingIntentsBalanceFormatted) {
                onOpenDeposit({
                  originAssetId: form.preferredDepositTokenId ?? undefined,
                  amount: form.missingIntentsBalanceFormatted,
                })
                return
              }

              if (!signerChainType) return
              if (!signerAddress) return
              if (!intents.intentsAccountId) return
              if (form.fundingAllocations.length === 0) return

              previewMutation.mutate(
                {
                  basketId,
                  funding: {
                    mode: 'MULTI',
                    allocations: form.fundingAllocations.map((a) => ({
                      fundingTokenId: a.token.id,
                      amountBase: a.amountBase.toString(),
                    })),
                  },
                  spendAmount: form.spendAmount.trim(),
                  slippageBps: form.parsedSlippageBps,
                  intentsAccountId: intents.intentsAccountId,
                  depositType: 'INTENTS',
                },
                {
                  onSuccess: (preview) => {
                    const fundingToken =
                      form.symbolTokens.find((t) => t.icon) ??
                      form.symbolTokens.at(0)
                    if (!fundingToken) return

                    onOpenConfirm({
                      preview,
                      fundingToken,
                      inputs: {
                        basketId,
                        spendAmount: form.spendAmount.trim(),
                        slippageBps: form.parsedSlippageBps,
                        signerChainType,
                        signerAddress,
                        funding: {
                          mode: 'MULTI',
                          allocations: form.fundingAllocations.map((a) => ({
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
          >
            {previewMutation.isPending
              ? 'Reviewing…'
              : form.missingIntentsBalanceFormatted && form.fundingSymbol
                ? `Deposit ${form.missingIntentsBalanceFormatted} ${form.fundingSymbol}`
                : 'Review quote'}
          </button>
        </div>

        <StatusBanner tone={status.tone}>
          <span className="font-bold">Next:</span> {status.message}
        </StatusBanner>
      </div>

      {!isExecutionWalletConnected ? (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-paper/95 p-3">
          <div className="w-full max-w-md border border-ink bg-paper p-3 text-t10">
            <div className="font-bold">
              Connect an EVM, Solana, NEAR, or Passkey wallet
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
