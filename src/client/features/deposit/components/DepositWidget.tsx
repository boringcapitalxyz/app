import { useCallback, useEffect, useRef } from 'react'
import {
  Dialog,
  DialogBackdrop,
  DialogPanel,
  DialogTitle,
} from '@headlessui/react'
import { useQuery } from '@tanstack/react-query'

import { DepositFormPanel } from './DepositFormPanel'
import { DepositQuotePanel } from './DepositQuotePanel'

import type { DepositToken } from '@/client/features/deposit/types'
import { useDepositFormState } from '@/client/features/deposit/hooks/useDepositFormState'
import { useDepositQuote } from '@/client/features/deposit/hooks/useDepositQuote'
import { useDepositStatus } from '@/client/features/deposit/hooks/useDepositStatus'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'

function normalizeSymbol(symbol: string) {
  return symbol.trim().toUpperCase()
}

function normalizeChainSlug(slug: string) {
  return slug.trim().toLowerCase()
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
    setOriginChainSlug,
    setSymbol,
    symbol,
  } = form

  const wallet = useWallet()
  const minimumQuote = useDepositQuote({
    originAssetId,
    originChainSlug,
    destinationAssetId,
    amount: '',
    depositType,
    onQuoteSuccess: () => {},
  })
  const quoteData = minimumQuote.quoteMutation.data

  const {
    refreshStatus,
    resetStatus,
    status: depositStatusValue,
    statusQuery,
  } = useDepositStatus(quoteData ?? null)

  const hasUserEditedRef = useRef(false)
  const lastRequestedDepositInfoKeyRef = useRef<string | null>(null)

  const prefillOriginAssetId = prefill?.originAssetId

  const resetQuoteUi = useCallback(() => {
    resetStatus()
    minimumQuote.quoteMutation.reset()
    lastRequestedDepositInfoKeyRef.current = null
  }, [minimumQuote.quoteMutation, resetStatus])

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

  useEffect(() => {
    if (!isOpen) return
    if (!originAssetId || !destinationAssetId || !originChainSlug) return
    if (minimumQuote.quoteMutation.isPending) return

    const normalizedOriginChain = originChainSlug.trim().toLowerCase()
    const identityKey =
      depositType === 'INTENTS'
        ? wallet.statesByChain.near?.address?.trim()
        : wallet.state.chainType && wallet.state.address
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
              canRequestQuote={Boolean(originAssetId && destinationAssetId)}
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
