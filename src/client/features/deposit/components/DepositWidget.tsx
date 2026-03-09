import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Dialog,
  DialogBackdrop,
  DialogPanel,
  DialogTitle,
} from '@headlessui/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { DepositFormPanel } from './DepositFormPanel'
import { DepositQuotePanel } from './DepositQuotePanel'

import type { DepositToken } from '@/client/features/deposit/types'
import type { ChainType, WalletState } from '@/client/integrations/wallet'
import { useFundingTokenBalance } from '@/client/features/buckets/hooks/useFundingTokenBalance'
import { useDepositFormState } from '@/client/features/deposit/hooks/useDepositFormState'
import { useDepositQuote } from '@/client/features/deposit/hooks/useDepositQuote'
import { useDepositSend } from '@/client/features/deposit/hooks/useDepositSend'
import { useDepositStatus } from '@/client/features/deposit/hooks/useDepositStatus'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useAccount, useWallet } from '@/client/integrations/wallet'
import { EVM_CHAIN_SLUG_CANDIDATES_BY_ID } from '@/client/integrations/wallet/shared/evmChainSlugCandidates'
import { deriveIntentsUserId } from '@/client/integrations/wallet/shared/intentsUserId'
import { presentAppError } from '@/client/ui/state/errorPresenter'
import { formatTokenAmountText } from '@/client/ui/lib/formatTokenAmount'
import { decimalToBaseUnits, formatBaseUnits } from '@/shared/domain/units'

function normalizeSymbol(symbol: string) {
  return symbol.trim().toUpperCase()
}

function normalizeChainSlug(slug: string) {
  return slug.trim().toLowerCase()
}

const EVM_ONECLICK_CHAINS: ReadonlySet<string> = new Set([
  'eth',
  'base',
  'arb',
  'op',
  'bsc',
  'pol',
  'avax',
  'gnosis',
])
const WIDGET_STATUS_POLL_INTERVAL_MS = 5_000
const PRE_DEPOSIT_STATUS_LABELS: ReadonlySet<string> = new Set([
  'NOT_CHECKED',
  'PENDING_DEPOSIT',
])
const POST_DEPOSIT_STATUS_LABELS: ReadonlySet<string> = new Set([
  'PROCESSING',
  'SUCCESS',
  'FAILED',
  'REFUNDED',
  'INCOMPLETE_DEPOSIT',
])
const TERMINAL_DEPOSIT_STATUS_LABELS: ReadonlySet<string> = new Set([
  'SUCCESS',
  'FAILED',
  'REFUNDED',
  'INCOMPLETE_DEPOSIT',
])

function chainSlugToWalletChainType(chainSlug: string): ChainType | null {
  const slug = chainSlug.trim().toLowerCase()
  if (slug === 'near') return 'near'
  if (slug === 'sol') return 'solana'
  if (EVM_ONECLICK_CHAINS.has(slug)) return 'evm'
  return null
}

function isValidAmount(value: string): boolean {
  const v = value.trim()
  if (!/^\d+(\.\d+)?$/.test(v)) return false
  return Number(v) > 0
}

function connectedChainSlugCandidatesFromWallet(
  state: WalletState,
): Array<string> {
  const chainType = state.chainType
  if (!chainType) return []
  if (chainType === 'near') return ['near']
  if (chainType === 'solana') return ['sol']
  if (chainType !== 'evm') return []

  const network = state.network?.trim().toLowerCase() ?? ''
  if (network === 'eth') return ['eth']
  const chainIdMatch = network.match(/^eth:(\d+)$/)
  if (!chainIdMatch) return ['eth']

  const chainId = Number(chainIdMatch[1])
  return EVM_CHAIN_SLUG_CANDIDATES_BY_ID[chainId] ?? ['eth']
}

export function DepositWidget({
  isOpen,
  onClose,
  onDepositSuccess,
  prefill,
}: {
  isOpen: boolean
  onClose: () => void
  onDepositSuccess?: (payload: { intentsAccountId: string | null }) => void
  prefill?: {
    originAssetId?: string
    amount?: string
    slippageBps?: string
  }
}) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()

  const tokensQuery = useQuery({
    ...trpc.deposit.tokens.queryOptions(),
    enabled: isOpen,
  })
  const tokens = (tokensQuery.data ?? []) as Array<DepositToken>

  const form = useDepositFormState(tokens)
  const {
    symbolOptions,
    depositType,
    destinationAssetId,
    originAssetId,
    originChainOptions,
    originChainSlug,
    originToken,
    setOriginChainSlug,
    setSymbol,
    symbol,
  } = form

  const wallet = useWallet()
  const account = useAccount()
  const [amount, setAmount] = useState(prefill?.amount ?? '')
  const [amountError, setAmountError] = useState<string | null>(null)
  const [isSending, setIsSending] = useState(false)
  const canRequestQuote = Boolean(originAssetId && destinationAssetId)
  const intentsAccountId = useMemo(() => {
    return deriveIntentsUserId({
      chainType: wallet.state.chainType,
      address: wallet.state.address,
    })
  }, [wallet.state.address, wallet.state.chainType])
  const canQuote = useMemo(() => {
    if (!canRequestQuote) return false
    if (!intentsAccountId) return false
    return true
  }, [canRequestQuote, intentsAccountId])

  const canWalletSend = useMemo(() => {
    if (!account.canMutate) return false
    const chainType = chainSlugToWalletChainType(originChainSlug)
    if (!chainType) return false
    if (wallet.state.chainType !== chainType) return false
    if (!wallet.state.address) return false
    return Boolean(originToken?.transferAssetId)
  }, [
    originChainSlug,
    account.canMutate,
    originToken?.transferAssetId,
    wallet.state.address,
    wallet.state.chainType,
  ])

  const quote = useDepositQuote({
    originAssetId,
    originChainSlug,
    destinationAssetId,
    amount,
    depositType,
    onQuoteSuccess: () => {},
  })

  const send = useDepositSend({ originToken })
  const walletTokenBalance = useFundingTokenBalance({
    token: canWalletSend ? originToken : null,
  })

  const walletSpendPresets = useMemo(() => {
    if (!originToken) return null
    const maxAmount = walletTokenBalance.maxSpendAmount?.trim()
    if (!maxAmount) return null
    try {
      const maxAmountBase = decimalToBaseUnits(maxAmount, originToken.decimals)
      if (maxAmountBase <= 0n) return null
      return {
        pct25: formatBaseUnits(
          (maxAmountBase * 25n) / 100n,
          originToken.decimals,
        ),
        pct50: formatBaseUnits(
          (maxAmountBase * 50n) / 100n,
          originToken.decimals,
        ),
        max: maxAmount,
      }
    } catch {
      return null
    }
  }, [originToken, walletTokenBalance.maxSpendAmount])

  const selectedSymbolOption = useMemo(() => {
    const normalized = normalizeSymbol(symbol)
    return (
      symbolOptions.find(
        (option) => normalizeSymbol(option.symbol) === normalized,
      ) ?? null
    )
  }, [symbol, symbolOptions])

  const resolveDefaultOriginChainSlugForSymbol = useCallback(
    (nextSymbol: string): string => {
      const normalizedNextSymbol = normalizeSymbol(nextSymbol)
      if (!normalizedNextSymbol) return ''

      const nextOriginChainSlugs = Array.from(
        new Set(
          tokens
            .filter(
              (token) => normalizeSymbol(token.symbol) === normalizedNextSymbol,
            )
            .map((token) => normalizeChainSlug(token.blockchain))
            .filter(Boolean),
        ),
      )

      if (nextOriginChainSlugs.length === 0) return ''

      const connectedCandidates = connectedChainSlugCandidatesFromWallet(
        wallet.state,
      )
      const connectedMatch = connectedCandidates.find((candidate) =>
        nextOriginChainSlugs.includes(candidate),
      )
      if (connectedMatch) return connectedMatch

      return nextOriginChainSlugs[0]
    },
    [tokens, wallet.state],
  )

  const quoteData = quote.quoteMutation.data ?? null

  const {
    refreshStatus,
    resetStatus,
    status: depositStatusValue,
    statusQuery,
  } = useDepositStatus(quoteData)
  const depositStatusLabel =
    depositStatusValue?.status.trim().toUpperCase() ?? 'NOT_CHECKED'
  const isPostDepositStatus = POST_DEPOSIT_STATUS_LABELS.has(depositStatusLabel)
  const isTerminalDepositStatus =
    TERMINAL_DEPOSIT_STATUS_LABELS.has(depositStatusLabel)
  const isPreDepositStatus = PRE_DEPOSIT_STATUS_LABELS.has(depositStatusLabel)
  const shouldShowQuotePanelOnly = Boolean(quoteData) && isPostDepositStatus
  const shouldWidgetPollStatus =
    Boolean(quoteData) &&
    (isPreDepositStatus || !isPostDepositStatus) &&
    !isTerminalDepositStatus

  const hasUserEditedRef = useRef(false)
  const lastRequestedQuoteKeyRef = useRef<string | null>(null)
  const handledDepositSuccessRef = useRef(false)
  const lastAutoRefreshQuoteIdRef = useRef<string | null>(null)

  const prefillOriginAssetId = prefill?.originAssetId

  const tokenIdsForIntentsBalance = useMemo(() => {
    return Array.from(new Set(tokens.map((t) => t.id).filter(Boolean))).slice(
      0,
      50,
    )
  }, [tokens])

  const resetQuoteUi = useCallback(() => {
    resetStatus()
    quote.quoteMutation.reset()
    send.resetSendState()
    setIsSending(false)
    setAmountError(null)
    lastRequestedQuoteKeyRef.current = null
    handledDepositSuccessRef.current = false
    lastAutoRefreshQuoteIdRef.current = null
  }, [quote.quoteMutation, resetStatus, send.resetSendState])

  useEffect(() => {
    if (!isOpen) {
      handledDepositSuccessRef.current = false
      lastAutoRefreshQuoteIdRef.current = null
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    if (!quoteData) return
    if (!shouldWidgetPollStatus) return
    if (statusQuery.isFetching) return

    const quoteId = quoteData.correlationId.trim() || 'pending'
    if (lastAutoRefreshQuoteIdRef.current === quoteId) return
    lastAutoRefreshQuoteIdRef.current = quoteId
    void refreshStatus()
  }, [
    isOpen,
    quoteData,
    refreshStatus,
    shouldWidgetPollStatus,
    statusQuery.isFetching,
  ])

  useEffect(() => {
    if (!isOpen) return
    if (!quoteData) return
    if (!shouldWidgetPollStatus) return
    if (statusQuery.isFetching) return

    const timeoutId = window.setTimeout(() => {
      void refreshStatus()
    }, WIDGET_STATUS_POLL_INTERVAL_MS)

    return () => window.clearTimeout(timeoutId)
  }, [
    isOpen,
    quoteData,
    refreshStatus,
    shouldWidgetPollStatus,
    statusQuery.isFetching,
  ])

  useEffect(() => {
    if (depositStatusValue?.status !== 'SUCCESS') return
    if (!quoteData) return
    if (handledDepositSuccessRef.current) return
    handledDepositSuccessRef.current = true

    const intentsAccountIdForBalances = quoteData.intentsAccountId.trim()
    if (intentsAccountIdForBalances) {
      const tokenIds = tokenIdsForIntentsBalance.length
        ? tokenIdsForIntentsBalance
        : ['missing']

      const intentsBalancesPathKey = trpc.wallet.getIntentsTokenBalances
        .queryKey({
          intentsAccountId: intentsAccountIdForBalances,
          tokenIds,
        })
        .slice(0, 1)
      const intentsOwnedPathKey = trpc.wallet.getIntentsOwnedTokenIds
        .queryKey({
          intentsAccountId: intentsAccountIdForBalances,
          limit: 500,
        })
        .slice(0, 1)
      const intentsTokensMetaPathKey = trpc.wallet.getIntentsTokensMeta
        .queryKey({ tokenIds })
        .slice(0, 1)

      void queryClient.invalidateQueries({ queryKey: intentsBalancesPathKey })
      void queryClient.invalidateQueries({ queryKey: intentsOwnedPathKey })
      void queryClient.invalidateQueries({ queryKey: intentsTokensMetaPathKey })
    }

    onDepositSuccess?.({
      intentsAccountId: intentsAccountIdForBalances || null,
    })
    onClose()
  }, [
    depositStatusValue?.status,
    onDepositSuccess,
    onClose,
    queryClient,
    quoteData,
    tokenIdsForIntentsBalance,
    trpc.wallet.getIntentsTokenBalances,
    trpc.wallet.getIntentsOwnedTokenIds,
    trpc.wallet.getIntentsTokensMeta,
  ])

  useEffect(() => {
    if (!tokens.length) return
    if (!prefillOriginAssetId) return
    if (hasUserEditedRef.current) return

    let didChangeFormInput = false

    const preferredTokenId = prefillOriginAssetId.trim()
    if (preferredTokenId) {
      const matched = tokens.find((t) => t.id === preferredTokenId)
      if (matched) {
        const nextSymbol = normalizeSymbol(matched.symbol)
        const nextChainSlug = normalizeChainSlug(matched.blockchain)

        if (nextSymbol && nextSymbol !== symbol) {
          setSymbol(nextSymbol)
          didChangeFormInput = true
        }

        if (nextChainSlug && nextChainSlug !== originChainSlug) {
          setOriginChainSlug(nextChainSlug)
          didChangeFormInput = true
        }
      }
    }

    if (didChangeFormInput) {
      resetQuoteUi()
    }
  }, [
    originChainSlug,
    resetQuoteUi,
    setOriginChainSlug,
    setSymbol,
    symbol,
    prefillOriginAssetId,
    tokens,
  ])

  const handleQuote = useCallback(() => {
    if (!canQuote) return

    resetStatus()
    quote.quoteMutation.reset()
    send.resetSendState()
    setIsSending(false)
    quote.requestQuote()
  }, [canQuote, quote, resetStatus, send])

  const handleSend = useCallback(async () => {
    if (!canWalletSend) return
    if (!canRequestQuote) return
    if (!isValidAmount(amount)) {
      setAmountError('Enter a valid amount.')
      return
    }
    if (!originToken) {
      setAmountError('Select a token to send.')
      return
    }

    let amountBase: bigint
    try {
      amountBase = decimalToBaseUnits(amount, originToken.decimals)
    } catch {
      setAmountError('Enter a valid amount.')
      return
    }
    if (amountBase <= 0n) {
      setAmountError('Enter a valid amount.')
      return
    }

    send.resetSendState()

    setIsSending(true)
    try {
      const freshQuote = await quote.requestQuoteAsync()

      if (!freshQuote) return
      const minAmountBase = BigInt(freshQuote.minAmountIn)
      if (amountBase < minAmountBase) {
        setAmountError(
          `Amount must be >= ${formatTokenAmountText(freshQuote.minAmountInFormatted)}.`,
        )
        return
      }

      resetStatus()
      await send.sendDeposit(freshQuote)
    } catch {
      // quote error is surfaced via quote.quoteMutation.error
    } finally {
      setIsSending(false)
    }
  }, [
    amount,
    canWalletSend,
    canRequestQuote,
    decimalToBaseUnits,
    originToken,
    quote.requestQuoteAsync,
    resetStatus,
    send.resetSendState,
    send.sendDeposit,
  ])

  const handleSelectWalletPresetAmount = useCallback(
    (preset: '25' | '50' | 'max') => {
      const nextAmount =
        preset === '25'
          ? walletSpendPresets?.pct25
          : preset === '50'
            ? walletSpendPresets?.pct50
            : walletSpendPresets?.max
      if (!nextAmount) return
      setAmount(nextAmount)
      setAmountError(null)
      send.resetSendState()
    },
    [send.resetSendState, walletSpendPresets],
  )

  useEffect(() => {
    if (!isOpen) return
    if (!canQuote) return
    if (!originAssetId || !destinationAssetId) return
    if (!intentsAccountId) return
    if (quote.quoteMutation.isPending) return

    const key = [
      originAssetId,
      destinationAssetId,
      originChainSlug.trim().toLowerCase(),
      depositType,
      intentsAccountId,
    ].join('|')

    if (lastRequestedQuoteKeyRef.current === key) return
    lastRequestedQuoteKeyRef.current = key
    quote.requestQuote()
  }, [
    canQuote,
    depositType,
    destinationAssetId,
    intentsAccountId,
    isOpen,
    originAssetId,
    originChainSlug,
    quote.quoteMutation.isPending,
    quote.requestQuote,
  ])

  return (
    <Dialog open={isOpen} onClose={onClose} className="relative z-[90]">
      <DialogBackdrop className="fixed inset-0 bg-ink/40" />

      <div className="fixed inset-0 flex w-screen items-end justify-center p-3 sm:items-center">
        <DialogPanel className="w-full max-w-2xl border border-ink bg-paper p-3">
          <div className="flex items-start justify-between gap-3">
            <DialogTitle className="text-t12 font-bold">Deposit</DialogTitle>
            <button type="button" className="t-btn" onClick={onClose}>
              ✕
            </button>
          </div>

          <div className="mt-4 space-y-2">
            {!shouldShowQuotePanelOnly ? (
              <DepositFormPanel
                canRequestQuote={canRequestQuote}
                quote={quoteData}
                quoteErrorMessage={
                  quote.quoteMutation.error
                    ? presentAppError(quote.quoteMutation.error).message
                    : undefined
                }
                isQuoting={quote.quoteMutation.isPending}
                amount={amount}
                onAmountChange={(next) => {
                  setAmount(next)
                  setAmountError(null)
                  send.resetSendState()
                }}
                onQuote={() => void handleQuote()}
                canQuote={
                  canQuote && !isSending && !quote.quoteMutation.isPending
                }
                onOriginChainChange={(next) => {
                  hasUserEditedRef.current = true
                  setOriginChainSlug(next)
                  resetQuoteUi()
                }}
                onSymbolChange={(next) => {
                  hasUserEditedRef.current = true
                  setSymbol(next)
                  setOriginChainSlug(
                    resolveDefaultOriginChainSlugForSymbol(next),
                  )
                  resetQuoteUi()
                }}
                originChainOptions={originChainOptions}
                originChainSlug={originChainSlug}
                symbol={symbol}
                symbolOptions={symbolOptions}
                walletSend={
                  canWalletSend
                    ? {
                        onSend: () => void handleSend(),
                        onSelectAmountPreset: handleSelectWalletPresetAmount,
                        isSending: isSending || send.submitMutation.isPending,
                        canSend:
                          Boolean(quoteData) &&
                          isValidAmount(amount) &&
                          canQuote &&
                          !isSending &&
                          !quote.quoteMutation.isPending &&
                          !send.submitMutation.isPending,
                        amountErrorMessage: amountError,
                        selectedTokenSymbol: normalizeSymbol(
                          selectedSymbolOption?.symbol ?? symbol,
                        ),
                        selectedTokenIcon: selectedSymbolOption?.icon,
                        presetAmounts: walletSpendPresets,
                        isLoadingMaxAmount: walletTokenBalance.isLoading,
                        maxAmountErrorMessage: walletTokenBalance.errorMessage,
                        walletErrorMessage: send.walletErrorMessage,
                        submitErrorMessage: send.submitMutation.error
                          ? presentAppError(send.submitMutation.error).message
                          : undefined,
                        txHash: send.txHash,
                      }
                    : null
                }
              />
            ) : null}

            {quoteData && shouldShowQuotePanelOnly ? (
              <DepositQuotePanel
                onRefreshStatus={() => void refreshStatus()}
                isRefreshingStatus={statusQuery.isFetching}
                quote={quoteData}
                status={depositStatusValue}
              />
            ) : null}
          </div>
        </DialogPanel>
      </div>
    </Dialog>
  )
}
