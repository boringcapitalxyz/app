import type { DepositQuote, DepositStatus } from '../types'

export function DepositQuotePanel({
  isNearConnected,
  isSending,
  isWalletConnected,
  onRefreshStatus,
  onSendDeposit,
  quote,
  status,
  submitErrorMessage,
  txHash,
  walletError,
}: {
  quote: DepositQuote
  isWalletConnected: boolean
  isNearConnected: boolean
  isSending: boolean
  onSendDeposit: () => void
  onRefreshStatus: () => void
  txHash: string | null
  status: DepositStatus | null
  walletError: string | null
  submitErrorMessage?: string
}) {
  return (
    <section className="t-panel">
      <h2 className="t-panel-title">QUOTE</h2>

      <div className="mt-4 grid gap-4 text-t10">
        <div className="grid gap-2">
          <div className="flex items-start justify-between gap-4">
            <span className="font-bold">Deposit type</span>
            <span className="truncate">{quote.depositType}</span>
          </div>
          <div className="flex items-start justify-between gap-4">
            <span className="font-bold">Recipient (Intents)</span>
            <span className="truncate">{quote.intentsAccountId}</span>
          </div>
          <div className="flex items-start justify-between gap-4">
            <span className="font-bold">Amount in</span>
            <span className="truncate tabular-nums">
              {quote.amountInFormatted}
            </span>
          </div>
          <div className="flex items-start justify-between gap-4">
            <span className="font-bold">Min out</span>
            <span className="truncate tabular-nums">{quote.minAmountOut}</span>
          </div>
        </div>

        <div className="border border-ink p-2">
          <div className="font-bold">Deposit address</div>
          <div
            className="mt-1 break-all font-mono text-t9"
            data-testid="deposit-address"
          >
            {quote.depositAddress}
          </div>
          {quote.depositMemo ? (
            <div className="mt-2 text-t9 text-muted">
              Memo:{' '}
              <span className="break-all font-mono">{quote.depositMemo}</span>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className="t-btn t-btn-primary disabled:cursor-not-allowed disabled:opacity-50"
            disabled={
              !quote.isLive ||
              (quote.depositType === 'ORIGIN_CHAIN' && !isWalletConnected) ||
              (quote.depositType === 'INTENTS' && !isNearConnected) ||
              isSending
            }
            onClick={onSendDeposit}
          >
            Send deposit
          </button>
          <button type="button" className="t-btn" onClick={onRefreshStatus}>
            Check status
          </button>
        </div>

        {quote.depositType === 'ORIGIN_CHAIN' ? (
          !isWalletConnected ? (
            <div className="text-t9 text-muted">
              Connect your wallet to submit the deposit.
            </div>
          ) : null
        ) : !isNearConnected ? (
          <div className="text-t9 text-muted">
            Connect your NEAR wallet to submit the deposit.
          </div>
        ) : null}

        {txHash ? (
          <div className="border border-ink p-2 text-t9">
            Tx hash: <span className="break-all font-mono">{txHash}</span>
          </div>
        ) : null}

        {status ? (
          <div className="border border-ink p-2 text-t9">
            Status: <span className="font-bold">{status.status}</span>{' '}
            <span className="text-muted">({status.updatedAt})</span>
          </div>
        ) : null}

        {walletError ? (
          <div
            className="border border-ink p-2 text-t9 text-red-700"
            data-testid="deposit-wallet-error"
          >
            {walletError}
          </div>
        ) : null}

        {submitErrorMessage ? (
          <div
            className="border border-ink p-2 text-t9 text-red-700"
            data-testid="deposit-submit-error"
          >
            {submitErrorMessage}
          </div>
        ) : null}
      </div>
    </section>
  )
}
