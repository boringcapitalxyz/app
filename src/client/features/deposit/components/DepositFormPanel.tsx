import type { DepositToken } from '../types'

import { getChainLabelFromAssetId } from '@/shared/domain/assetId'

type OriginChainOption = { slug: string; label: string }

export function DepositFormPanel({
  amount,
  availableSymbols,
  canRequestQuote,
  destinationToken,
  isQuoting,
  onAmountChange,
  onOriginChainChange,
  onRequestQuote,
  onSlippageBpsChange,
  onSymbolChange,
  originChainOptions,
  originChainSlug,
  originToken,
  quoteErrorMessage,
  slippageBps,
  symbol,
}: {
  symbol: string
  availableSymbols: Array<string>
  canRequestQuote: boolean
  originChainSlug: string
  originChainOptions: Array<OriginChainOption>
  originToken: DepositToken | null
  destinationToken: DepositToken | null
  amount: string
  slippageBps: string
  isQuoting: boolean
  quoteErrorMessage?: string
  onSymbolChange: (next: string) => void
  onOriginChainChange: (next: string) => void
  onAmountChange: (next: string) => void
  onSlippageBpsChange: (next: string) => void
  onRequestQuote: () => void
}) {
  return (
    <section className="t-panel">
      <h1 className="t-panel-title">DEPOSIT</h1>

      <div className="mt-4 grid gap-3 text-t10">
        <div className="text-t9 text-muted">
          Create a 1Click deposit quote to fund an Intents account (USDC/USDT
          only).
        </div>

        <label className="flex flex-col gap-1">
          <span className="font-bold">Token</span>
          <div className="flex items-center gap-2">
            {originToken?.icon ? (
              <img
                src={originToken.icon}
                alt=""
                className="h-5 w-5 rounded-full"
              />
            ) : destinationToken?.icon ? (
              <img
                src={destinationToken.icon}
                alt=""
                className="h-5 w-5 rounded-full"
              />
            ) : null}
            <select
              className="t-select"
              value={symbol}
              onChange={(e) => onSymbolChange(e.target.value)}
              disabled={availableSymbols.length === 0}
              data-testid="deposit-token-symbol"
            >
              {availableSymbols.length === 0 ? (
                <option value="">No tokens available</option>
              ) : (
                availableSymbols.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))
              )}
            </select>
          </div>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-bold">From chain</span>
          <select
            className="t-select"
            value={originChainSlug}
            onChange={(e) => onOriginChainChange(e.target.value)}
            disabled={originChainOptions.length === 0}
            data-testid="deposit-origin-chain"
          >
            {originChainOptions.length === 0 ? (
              <option value="">No chains available</option>
            ) : (
              originChainOptions.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.label}
                </option>
              ))
            )}
          </select>
        </label>

        <div className="flex flex-col gap-1">
          <span className="font-bold">To (Intents)</span>
          <div className="flex items-center gap-2">
            {destinationToken?.icon ? (
              <img
                src={destinationToken.icon}
                alt=""
                className="h-5 w-5 rounded-full"
              />
            ) : null}
            <div className="t-input flex-1">
              {destinationToken
                ? `${destinationToken.symbol} (${getChainLabelFromAssetId(destinationToken.id)})`
                : 'No Intents asset available'}
            </div>
          </div>
        </div>

        <label className="flex flex-col gap-1">
          <span className="font-bold">Amount</span>
          <input
            className="t-input"
            value={amount}
            onChange={(e) => onAmountChange(e.target.value)}
            placeholder="e.g. 100"
            inputMode="decimal"
            data-testid="deposit-amount"
          />
          <div className="text-t9 text-muted">Leave blank to use minimum.</div>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-bold">Slippage (bps)</span>
          <input
            className="t-input"
            value={slippageBps}
            onChange={(e) => onSlippageBpsChange(e.target.value)}
            placeholder="e.g. 50"
            inputMode="numeric"
          />
        </label>

        <div className="flex flex-wrap gap-3 pt-1">
          <button
            type="button"
            disabled={isQuoting || !canRequestQuote}
            onClick={onRequestQuote}
            className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isQuoting
              ? 'Quoting…'
              : amount
                ? 'Get quote'
                : 'Get minimum quote'}
          </button>
        </div>

        {quoteErrorMessage ? (
          <div className="t-panel text-red-700">{quoteErrorMessage}</div>
        ) : null}
      </div>
    </section>
  )
}
