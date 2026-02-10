import { Radio, RadioGroup } from '@headlessui/react'
import { QRCodeSVG } from 'qrcode.react'

import type { DepositQuote } from '@/client/features/deposit/types'

import { Address } from '@/client/ui/components/Address'
import { CopyValueRow } from '@/client/ui/components/CopyValueRow'
import { TokenSymbolTabs } from '@/client/ui/components/TokenSymbolTabs'

type OriginChainOption = { slug: string; label: string }
type SymbolOption = { symbol: string; icon?: string }
type WalletSendState = {
  onSend: () => void
  isSending: boolean
  canSend: boolean
  walletErrorMessage?: string | null
  submitErrorMessage?: string
  txHash?: string | null
}

function getChainAbbrFromSlug(slug: string) {
  const key = slug.trim().toLowerCase()
  const bySlug: Record<string, string> = {
    near: 'NEAR',
    sol: 'SOL',
    eth: 'ETH',
    base: 'BASE',
    arb: 'ARB',
    op: 'OP',
    bsc: 'BSC',
    pol: 'POL',
    avax: 'AVAX',
    gnosis: 'GNO',
  }
  return bySlug[key] ?? key.toUpperCase()
}

function getChainIconSrcFromSlug(
  slug: string,
  selected: boolean,
): string | null {
  const key = slug.trim().toLowerCase()
  const bySlug: Partial<
    Record<string, { default: string; selected?: string }>
  > = {
    near: {
      default: '/static/icons/network/near_dark.svg',
      selected: '/static/icons/network/near.svg',
    },
    sol: {
      default: '/static/icons/network/solana.svg',
    },
    eth: {
      default: '/static/icons/network/ethereum.svg',
      selected: '/static/icons/network/ethereum_white.svg',
    },
    base: {
      default: '/static/icons/network/base.svg',
    },
    arb: {
      default: '/static/icons/network/arbitrum.svg',
    },
    op: {
      default: '/static/icons/network/optimism.svg',
      selected: '/static/icons/network/optimism_dark.svg',
    },
    bsc: {
      default: '/static/icons/network/bsc.svg',
    },
    pol: {
      default: '/static/icons/network/polygon.svg',
    },
    avax: {
      default: '/static/icons/network/avalanche.svg',
    },
    gnosis: {
      default: '/static/icons/network/gnosis.svg',
      selected: '/static/icons/network/gnosis_white.svg',
    },
    tron: {
      default: '/static/icons/network/tron.svg',
    },
    stellar: {
      default: '/static/icons/network/stellar.svg',
    },
  }

  const meta = bySlug[key]
  if (meta) return selected ? (meta.selected ?? meta.default) : meta.default
  if (!key) return null
  return '/static/icons/wallets/wallet-connect.svg'
}

export function DepositFormPanel({
  amount,
  canQuote,
  canRequestQuote,
  isQuoting,
  onAmountChange,
  onOriginChainChange,
  onQuote,
  onSymbolChange,
  originChainOptions,
  originChainSlug,
  quote,
  quoteErrorMessage,
  symbol,
  symbolOptions,
  walletSend,
}: {
  amount: string
  onAmountChange: (next: string) => void
  canQuote: boolean
  symbol: string
  symbolOptions: Array<SymbolOption>
  canRequestQuote: boolean
  originChainSlug: string
  originChainOptions: Array<OriginChainOption>
  quote: DepositQuote | null
  quoteErrorMessage?: string
  isQuoting: boolean
  onSymbolChange: (next: string) => void
  onOriginChainChange: (next: string) => void
  onQuote: () => void
  walletSend?: WalletSendState | null
}) {
  const depositAddress = quote?.depositAddress ?? null
  const depositMemo = quote?.depositMemo ?? null
  const minimumDepositFormatted = quote?.minAmountInFormatted ?? null
  const quotedAmountFormatted = quote?.amountInFormatted ?? null
  const quoteDeadline = quote?.deadline ?? null

  const depositDetailsPanel = (
    <div className="p-2">
      <div className="flex items-center justify-between gap-3">
        <span className="font-bold">Deposit address</span>
        <button
          type="button"
          className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
          disabled={!canQuote || isQuoting}
          onClick={onQuote}
        >
          {isQuoting ? 'Quoting…' : depositAddress ? 'Refresh' : 'Quote'}
        </button>
      </div>
      <div className="mt-1 text-t9 text-muted">
        Always double-check — the address may change when refreshed.
      </div>

      <div className="mt-2 grid gap-3 sm:grid-cols-[auto_1fr] sm:items-start">
        <div className="w-fit">
          {depositAddress ? (
            <QRCodeSVG
              value={depositAddress}
              size={128}
              bgColor="#ffffff"
              fgColor="#000000"
              includeMargin
            />
          ) : (
            <div className="flex h-[128px] w-[128px] items-center justify-center text-t9 text-muted">
              {isQuoting ? 'Loading…' : '—'}
            </div>
          )}
        </div>

        <div className="grid gap-2">
          <CopyValueRow
            value={depositAddress}
            renderValue={(value) => <Address address={value} />}
            placeholder={
              isQuoting
                ? 'Loading…'
                : !canRequestQuote
                  ? 'Select a token and chain to quote.'
                  : !amount.trim()
                    ? 'Enter an amount, then quote to generate your deposit address.'
                    : canQuote
                      ? 'Click quote to generate your deposit address.'
                      : 'Connect a wallet to quote.'
            }
            valueTestId="deposit-address"
            buttonTitle="Copy address"
          />

          {depositMemo ? (
            <div className="border border-ink p-2">
              <div className="text-t9 font-bold">Memo</div>
              <div className="mt-1">
                <CopyValueRow value={depositMemo} buttonTitle="Copy memo" />
              </div>
            </div>
          ) : null}

          {quotedAmountFormatted ? (
            <div className="text-t9 text-muted">
              Quote amount:{' '}
              <span className="font-mono tabular-nums text-ink">
                {quotedAmountFormatted}
              </span>
            </div>
          ) : null}

          {minimumDepositFormatted ? (
            <div className="text-t9 text-muted">
              Minimum accepted:{' '}
              <span className="font-mono tabular-nums text-ink">
                {minimumDepositFormatted}
              </span>
            </div>
          ) : null}

          {quoteDeadline ? (
            <div className="text-t9 text-muted">
              Expires:{' '}
              <span className="font-mono tabular-nums text-ink">
                {quoteDeadline}
              </span>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )

  return (
    <section className="t-panel">
      <h1 className="t-panel-title">DEPOSIT</h1>

      <div className="mt-4 grid gap-3 text-t10">
        <div className="text-t9 text-muted">
          {walletSend
            ? 'Quote a deposit address, then send any amount >= the minimum (sending more is OK), or use SEND to transfer from your wallet.'
            : 'Quote a deposit address, then send any amount >= the minimum to the address below. Sending less than the minimum will be refunded.'}
        </div>

        <div className="flex flex-col gap-1">
          <span className="font-bold">Token</span>
          {symbolOptions.length === 0 ? (
            <div
              className="t-input text-muted"
              data-testid="deposit-token-symbol"
            >
              No tokens available
            </div>
          ) : (
            <TokenSymbolTabs
              value={symbol}
              options={symbolOptions}
              onChange={onSymbolChange}
              testId="deposit-token-symbol"
            />
          )}
        </div>

        <div className="flex flex-col gap-1">
          <span className="font-bold">From chain</span>
          {originChainOptions.length === 0 ? (
            <div
              className="t-input text-muted"
              data-testid="deposit-origin-chain"
            >
              No chains available
            </div>
          ) : (
            <RadioGroup
              value={originChainSlug}
              onChange={onOriginChainChange}
              aria-label="From chain"
              className="flex flex-wrap gap-2"
              data-testid="deposit-origin-chain"
            >
              {originChainOptions.map((c) => {
                const abbr = getChainAbbrFromSlug(c.slug)
                const isSelected = originChainSlug === c.slug
                const iconSrc = getChainIconSrcFromSlug(c.slug, isSelected)
                return (
                  <Radio
                    key={c.slug}
                    value={c.slug}
                    as="button"
                    type="button"
                    title={c.label}
                    data-testid={`deposit-origin-chain-${c.slug}`}
                    className={({ checked }) =>
                      [
                        'flex items-center gap-1 border border-ink px-2 py-1 text-t10 font-bold uppercase tracking-wide',
                        'focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ink',
                        checked ? 'bg-ink text-paper' : 'bg-paper text-ink',
                      ].join(' ')
                    }
                  >
                    {iconSrc ? (
                      <img
                        src={iconSrc}
                        alt=""
                        className="h-4 w-4 object-contain"
                      />
                    ) : null}
                    <span>{abbr}</span>
                  </Radio>
                )
              })}
            </RadioGroup>
          )}
        </div>

        <div className="p-2">
          <div className="flex items-center justify-between gap-3">
            <span className="font-bold">Amount</span>
          </div>

          <div className="mt-2 grid gap-2">
            <input
              className="t-input w-full font-mono tabular-nums"
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(e) => onAmountChange(e.target.value)}
            />

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
                disabled={
                  !canQuote || isQuoting || Boolean(walletSend?.isSending)
                }
                onClick={onQuote}
              >
                {isQuoting
                  ? 'QUOTING…'
                  : depositAddress
                    ? 'REFRESH QUOTE'
                    : 'QUOTE'}
              </button>

              {walletSend ? (
                <button
                  type="button"
                  className="t-btn t-btn-primary disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={!walletSend.canSend || walletSend.isSending}
                  onClick={walletSend.onSend}
                >
                  {walletSend.isSending ? 'SENDING…' : 'SEND'}
                </button>
              ) : null}
            </div>

            {walletSend?.txHash ? (
              <div className="border border-ink p-2">
                <div className="text-t9 font-bold">Tx hash</div>
                <div className="mt-1">
                  <CopyValueRow
                    value={walletSend.txHash}
                    buttonTitle="Copy tx hash"
                  />
                </div>
              </div>
            ) : null}

            {quoteErrorMessage ? (
              <div className="t-panel text-red-700">{quoteErrorMessage}</div>
            ) : null}

            {walletSend?.walletErrorMessage ? (
              <div className="t-panel text-red-700">
                {walletSend.walletErrorMessage}
              </div>
            ) : null}

            {walletSend?.submitErrorMessage ? (
              <div className="t-panel text-red-700">
                {walletSend.submitErrorMessage}
              </div>
            ) : null}
          </div>
        </div>

        {depositDetailsPanel}
      </div>
    </section>
  )
}
