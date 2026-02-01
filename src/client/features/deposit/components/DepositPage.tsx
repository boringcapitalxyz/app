import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'

import { DepositFormPanel } from './DepositFormPanel'
import { DepositQuotePanel } from './DepositQuotePanel'

import type { DepositToken } from '@/client/features/deposit/types'
import { useDepositFormState } from '@/client/features/deposit/hooks/useDepositFormState'
import { useDepositQuote } from '@/client/features/deposit/hooks/useDepositQuote'
import { useDepositSend } from '@/client/features/deposit/hooks/useDepositSend'
import { useDepositStatus } from '@/client/features/deposit/hooks/useDepositStatus'
import { useTRPC } from '@/client/integrations/trpc/react'

export function DepositPage() {
  const trpc = useTRPC()

  const tokensQuery = useQuery(trpc.deposit.tokens.queryOptions())
  const tokens = (tokensQuery.data ?? []) as Array<DepositToken>

  const form = useDepositFormState(tokens)
  const send = useDepositSend({ originToken: form.originToken })
  const quote = useDepositQuote({
    originAssetId: form.originAssetId,
    originChainSlug: form.originChainSlug,
    destinationAssetId: form.destinationAssetId,
    amount: form.amount,
    slippageBps: form.slippageBps,
    depositType: form.depositType,
    onQuoteSuccess: send.resetSendState,
  })
  const quoteData = quote.quoteMutation.data
  const status = useDepositStatus(quoteData ?? null)

  useEffect(() => {
    if (!quoteData) return
    if (form.amount) return
    form.setAmount(quoteData.amountInFormatted)
  }, [form.amount, form.setAmount, quoteData])

  const resetQuoteUi = () => {
    send.resetSendState()
    status.resetStatus()
    quote.quoteMutation.reset()
  }

  return (
    <div className="space-y-6">
      <DepositFormPanel
        amount={form.amount}
        availableSymbols={form.availableSymbols}
        canRequestQuote={Boolean(form.originAssetId && form.destinationAssetId)}
        destinationToken={form.destinationToken}
        isQuoting={quote.quoteMutation.isPending}
        onAmountChange={(next) => form.setAmount(next)}
        onOriginChainChange={(next) => {
          form.setOriginChainSlug(next)
          resetQuoteUi()
        }}
        onRequestQuote={() => {
          send.clearWalletError()
          quote.requestQuote()
        }}
        onSlippageBpsChange={(next) => form.setSlippageBps(next)}
        onSymbolChange={(next) => {
          form.setSymbol(next)
          form.setOriginChainSlug('')
          resetQuoteUi()
        }}
        originChainOptions={form.originChainOptions}
        originChainSlug={form.originChainSlug}
        originToken={form.originToken}
        quoteErrorMessage={quote.quoteMutation.error?.message}
        slippageBps={form.slippageBps}
        symbol={form.symbol}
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
          onRefreshStatus={() => void status.refreshStatus()}
          onSendDeposit={() => {
            status.resetStatus()
            void send.sendDeposit(quoteData)
          }}
          quote={quoteData}
          status={status.status}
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
  )
}
