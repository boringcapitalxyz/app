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
import type { ChainType } from '@/client/integrations/wallet'
import { useDepositFormState } from '@/client/features/deposit/hooks/useDepositFormState'
import { useDepositQuote } from '@/client/features/deposit/hooks/useDepositQuote'
import { useDepositSend } from '@/client/features/deposit/hooks/useDepositSend'
import { useDepositStatus } from '@/client/features/deposit/hooks/useDepositStatus'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'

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

export function DepositWidget({
  isOpen,
  onClose,
  prefill,
}: {
  isOpen: boolean
  onClose: () => void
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
  const [amount, setAmount] = useState(prefill?.amount ?? '')
  const [isSending, setIsSending] = useState(false)
  const canRequestQuote = Boolean(originAssetId && destinationAssetId)

  const canWalletSend = useMemo(() => {
    const chainType = chainSlugToWalletChainType(originChainSlug)
    if (!chainType) return false
    if (!wallet.state.chainType || !wallet.state.address) return false
    if (wallet.state.chainType !== chainType) return false
    return Boolean(originToken?.transferAssetId)
  }, [
    originChainSlug,
    originToken?.transferAssetId,
    wallet.state.address,
    wallet.state.chainType,
  ])

  const minimumQuote = useDepositQuote({
    originAssetId,
    originChainSlug,
    destinationAssetId,
    amount: '',
    depositType,
    onQuoteSuccess: () => {},
  })
  const sendQuote = useDepositQuote({
    originAssetId,
    originChainSlug,
    destinationAssetId,
    amount,
    depositType,
    onQuoteSuccess: () => {},
  })

  const send = useDepositSend({ originToken })

  const quoteData =
    sendQuote.quoteMutation.data ?? minimumQuote.quoteMutation.data

  const {
    refreshStatus,
    resetStatus,
    status: depositStatusValue,
    statusQuery,
  } = useDepositStatus(quoteData ?? null)

  const hasUserEditedRef = useRef(false)
  const lastRequestedDepositInfoKeyRef = useRef<string | null>(null)
  const handledDepositSuccessRef = useRef(false)

  const prefillOriginAssetId = prefill?.originAssetId

  const tokenIdsForIntentsBalance = useMemo(() => {
    return Array.from(new Set(tokens.map((t) => t.id).filter(Boolean))).slice(
      0,
      50,
    )
  }, [tokens])

  const resetQuoteUi = useCallback(() => {
    resetStatus()
    minimumQuote.quoteMutation.reset()
    sendQuote.quoteMutation.reset()
    send.resetSendState()
    setIsSending(false)
    lastRequestedDepositInfoKeyRef.current = null
    handledDepositSuccessRef.current = false
  }, [
    minimumQuote.quoteMutation,
    resetStatus,
    send.resetSendState,
    sendQuote.quoteMutation,
  ])

  useEffect(() => {
    if (!isOpen) handledDepositSuccessRef.current = false
  }, [isOpen])

  useEffect(() => {
    if (depositStatusValue?.status !== 'SUCCESS') return
    if (handledDepositSuccessRef.current) return
    handledDepositSuccessRef.current = true

    const intentsAccountId = quoteData?.intentsAccountId.trim()
    if (intentsAccountId && tokenIdsForIntentsBalance.length > 0) {
      const balancesQuery = trpc.wallet.getIntentsTokenBalances.queryOptions({
        intentsAccountId,
        tokenIds: tokenIdsForIntentsBalance,
      })
      void queryClient.invalidateQueries({ queryKey: balancesQuery.queryKey })
    }

    onClose()
  }, [
    depositStatusValue?.status,
    onClose,
    queryClient,
    quoteData?.intentsAccountId,
    tokenIdsForIntentsBalance,
    trpc.wallet.getIntentsTokenBalances,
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

  const handleSend = useCallback(async () => {
    if (!canWalletSend) return
    if (!canRequestQuote) return
    if (!isValidAmount(amount)) return

    sendQuote.quoteMutation.reset()
    send.resetSendState()

    setIsSending(true)
    try {
      const quote = await sendQuote.requestQuoteAsync()
      if (!quote) return
      await send.sendDeposit(quote)
    } catch {
      // quote error is surfaced via sendQuote.quoteMutation.error
    } finally {
      setIsSending(false)
    }
  }, [
    amount,
    canWalletSend,
    canRequestQuote,
    send.resetSendState,
    send.sendDeposit,
    sendQuote.quoteMutation,
    sendQuote.requestQuoteAsync,
  ])

  useEffect(() => {
    if (!isOpen) return
    if (!originAssetId || !destinationAssetId || !originChainSlug) return
    if (minimumQuote.quoteMutation.isPending) return

    const normalizedOriginChain = originChainSlug.trim().toLowerCase()
    const identityKey =
      wallet.state.chainType && wallet.state.address
        ? `${wallet.state.chainType}:${wallet.state.address.trim()}`
        : null
    if (!identityKey) return

    const key = [
      originAssetId,
      destinationAssetId,
      normalizedOriginChain,
      depositType,
      identityKey,
    ].join('|')

    if (lastRequestedDepositInfoKeyRef.current === key) return
    lastRequestedDepositInfoKeyRef.current = key
    minimumQuote.requestQuote()
  }, [
    depositType,
    destinationAssetId,
    isOpen,
    minimumQuote,
    originAssetId,
    originChainSlug,
    wallet.state.address,
    wallet.state.chainType,
    wallet.statesByChain.near?.address,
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

          <div className="mt-4 space-y-6">
            <DepositFormPanel
              canRequestQuote={canRequestQuote}
              depositAddress={
                minimumQuote.quoteMutation.data?.depositAddress ?? null
              }
              depositMemo={minimumQuote.quoteMutation.data?.depositMemo}
              depositInfoErrorMessage={
                minimumQuote.quoteMutation.error?.message
              }
              isFetchingDepositInfo={minimumQuote.quoteMutation.isPending}
              minimumDepositFormatted={
                minimumQuote.quoteMutation.data?.minAmountInFormatted ?? null
              }
              onOriginChainChange={(next) => {
                hasUserEditedRef.current = true
                setOriginChainSlug(next)
                resetQuoteUi()
              }}
              onRefreshDepositInfo={() => {
                lastRequestedDepositInfoKeyRef.current = null
                minimumQuote.quoteMutation.reset()
                minimumQuote.requestQuote()
              }}
              onSymbolChange={(next) => {
                hasUserEditedRef.current = true
                setSymbol(next)
                setOriginChainSlug('')
                resetQuoteUi()
              }}
              originChainOptions={originChainOptions}
              originChainSlug={originChainSlug}
              symbol={symbol}
              symbolOptions={symbolOptions}
              walletSend={
                canWalletSend
                  ? {
                      amount,
                      onAmountChange: (next) => {
                        setAmount(next)
                        sendQuote.quoteMutation.reset()
                        send.resetSendState()
                      },
                      onSend: () => void handleSend(),
                      isSending:
                        isSending ||
                        sendQuote.quoteMutation.isPending ||
                        send.submitMutation.isPending,
                      canSend:
                        canRequestQuote &&
                        isValidAmount(amount) &&
                        !isSending &&
                        !sendQuote.quoteMutation.isPending &&
                        !send.submitMutation.isPending,
                      quoteErrorMessage: sendQuote.quoteMutation.error?.message,
                      walletErrorMessage: send.walletError,
                      submitErrorMessage: send.submitMutation.error?.message,
                      txHash: send.txHash,
                    }
                  : null
              }
            />

            {quoteData ? (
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
