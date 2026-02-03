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
import { useDepositSend } from '@/client/features/deposit/hooks/useDepositSend'
import { useDepositStatus } from '@/client/features/deposit/hooks/useDepositStatus'
import { useTRPC } from '@/client/integrations/trpc/react'

function normalizeSymbol(symbol: string) {
  return symbol.trim().toUpperCase()
}

function normalizeChainSlug(slug: string) {
  return slug.trim().toLowerCase()
}

function isNonZeroDecimalString(value: string) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0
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
    amount,
    symbolOptions,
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
  } = form

  const send = useDepositSend({ originToken })
  const quote = useDepositQuote({
    originAssetId,
    originChainSlug,
    destinationAssetId,
    amount,
    slippageBps,
    depositType,
    onQuoteSuccess: send.resetSendState,
  })
  const quoteData = quote.quoteMutation.data
  const {
    refreshStatus,
    resetStatus,
    status: depositStatusValue,
  } = useDepositStatus(quoteData ?? null)

  const hasUserEditedRef = useRef(false)

  const prefillOriginAssetId = prefill?.originAssetId
  const prefillAmount = prefill?.amount
  const prefillSlippageBps = prefill?.slippageBps

  const resetQuoteUi = useCallback(() => {
    send.resetSendState()
    resetStatus()
    quote.quoteMutation.reset()
  }, [quote.quoteMutation, resetStatus, send.resetSendState])

  useEffect(() => {
    if (!tokens.length) return
    if (!prefillOriginAssetId && !prefillAmount && !prefillSlippageBps) {
      return
    }
    if (hasUserEditedRef.current) return

    let didChangeFormInput = false

    const preferredTokenId = prefillOriginAssetId?.trim()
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

    const preferredAmount = prefillAmount?.trim()
    if (!amount && preferredAmount && isNonZeroDecimalString(preferredAmount)) {
      setAmount(preferredAmount)
      didChangeFormInput = true
    }

    const preferredSlippageBps = prefillSlippageBps?.trim()
    if (preferredSlippageBps && preferredSlippageBps !== slippageBps) {
      setSlippageBps(preferredSlippageBps)
      didChangeFormInput = true
    }

    if (didChangeFormInput) {
      resetQuoteUi()
    }
  }, [
    amount,
    originChainSlug,
    resetQuoteUi,
    setAmount,
    setOriginChainSlug,
    setSlippageBps,
    setSymbol,
    slippageBps,
    symbol,
    prefillAmount,
    prefillOriginAssetId,
    prefillSlippageBps,
    tokens,
  ])

  useEffect(() => {
    if (!quoteData) return
    if (amount) return
    setAmount(quoteData.amountInFormatted)
  }, [amount, quoteData, setAmount])

  const markUserEdited = () => {
    hasUserEditedRef.current = true
  }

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
              amount={amount}
              canRequestQuote={Boolean(originAssetId && destinationAssetId)}
              destinationToken={destinationToken}
              isQuoting={quote.quoteMutation.isPending}
              onAmountChange={(next) => {
                markUserEdited()
                setAmount(next)
              }}
              onOriginChainChange={(next) => {
                markUserEdited()
                setOriginChainSlug(next)
                resetQuoteUi()
              }}
              onRequestQuote={() => {
                send.clearWalletError()
                quote.requestQuote()
              }}
              onSlippageBpsChange={(next) => {
                markUserEdited()
                setSlippageBps(next)
              }}
              onSymbolChange={(next) => {
                markUserEdited()
                setSymbol(next)
                setOriginChainSlug('')
                resetQuoteUi()
              }}
              originChainOptions={originChainOptions}
              originChainSlug={originChainSlug}
              quoteErrorMessage={quote.quoteMutation.error?.message}
              slippageBps={slippageBps}
              symbol={symbol}
              symbolOptions={symbolOptions}
            />

            {quoteData ? (
              <DepositQuotePanel
                isNearConnected={Boolean(send.near.accountId)}
                isSending={send.submitMutation.isPending}
                isWalletConnected={
                  send.wallet.isReady &&
                  Boolean(send.wallet.state.address) &&
                  Boolean(send.wallet.state.chainType)
                }
                onRefreshStatus={() => void refreshStatus()}
                onSendDeposit={() => {
                  resetStatus()
                  void send.sendDeposit(quoteData)
                }}
                quote={quoteData}
                status={depositStatusValue}
                submitErrorMessage={
                  send.submitMutation.isError
                    ? send.submitMutation.error.message
                    : undefined
                }
                txHash={send.txHash}
                walletError={send.walletError}
              />
            ) : null}
          </div>
        </DialogPanel>
      </div>
    </Dialog>
  )
}
