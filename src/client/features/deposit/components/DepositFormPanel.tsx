import { Radio, RadioGroup } from '@headlessui/react'
import { QRCodeSVG } from 'qrcode.react'

import { CopyValueRow } from '@/client/ui/components/CopyValueRow'
import { TokenSymbolTabs } from '@/client/ui/components/TokenSymbolTabs'

type OriginChainOption = { slug: string; label: string }
type SymbolOption = { symbol: string; icon?: string }
type WalletSendState = {
  amount: string
  onAmountChange: (next: string) => void
  onSend: () => void
  isSending: boolean
  canSend: boolean
  quoteErrorMessage?: string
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
  canRequestQuote,
  depositAddress,
  depositMemo,
  isFetchingDepositInfo,
  minimumDepositFormatted,
  onOriginChainChange,
  onRefreshDepositInfo,
  onSymbolChange,
  originChainOptions,
  originChainSlug,
  depositInfoErrorMessage,
  symbol,
  symbolOptions,
  walletSend,
}: {
  symbol: string
  symbolOptions: Array<SymbolOption>
  canRequestQuote: boolean
  originChainSlug: string
  originChainOptions: Array<OriginChainOption>
  depositAddress: string | null
  depositMemo?: string | null
  minimumDepositFormatted: string | null
  isFetchingDepositInfo: boolean
  depositInfoErrorMessage?: string
  onSymbolChange: (next: string) => void
  onOriginChainChange: (next: string) => void
  onRefreshDepositInfo: () => void
  walletSend?: WalletSendState | null
}) {
  return (
    <section className="t-panel">
      <h1 className="t-panel-title">DEPOSIT</h1>

      <div className="mt-4 grid gap-3 text-t10">
        <div className="text-t9 text-muted">
          {walletSend
            ? 'Connected wallet matches the selected chain. Enter an amount and send directly.'
            : 'Deposit USDC/USDT to your Intents account using the address below. Origin-chain wallet connection is not required.'}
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

        {walletSend ? (
          <div className="p-2">
            <div className="flex items-center justify-between gap-3">
              <span className="font-bold">Amount</span>
              <button
                type="button"
                className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
                disabled={!canRequestQuote || isFetchingDepositInfo}
                onClick={onRefreshDepositInfo}
                title="Refresh deposit details"
              >
                {isFetchingDepositInfo ? 'Loading…' : 'Refresh'}
              </button>
            </div>

            <div className="mt-2 grid gap-2">
              <input
                className="t-input w-full font-mono tabular-nums"
                inputMode="decimal"
                placeholder="0.00"
                value={walletSend.amount}
                onChange={(e) => walletSend.onAmountChange(e.target.value)}
              />

              <button
                type="button"
                className="t-btn t-btn-primary disabled:cursor-not-allowed disabled:opacity-50"
                disabled={!walletSend.canSend || walletSend.isSending}
                onClick={walletSend.onSend}
              >
                {walletSend.isSending ? 'SENDING…' : 'SEND'}
              </button>

              {minimumDepositFormatted ? (
                <div className="text-t9 text-muted">
                  Minimum deposit:{' '}
                  <span className="font-mono tabular-nums text-ink">
                    {minimumDepositFormatted}
                  </span>
                </div>
              ) : null}

              {walletSend.txHash ? (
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

              {walletSend.quoteErrorMessage ? (
                <div className="t-panel text-red-700">
                  {walletSend.quoteErrorMessage}
                </div>
              ) : null}

              {walletSend.walletErrorMessage ? (
                <div className="t-panel text-red-700">
                  {walletSend.walletErrorMessage}
                </div>
              ) : null}

              {walletSend.submitErrorMessage ? (
                <div className="t-panel text-red-700">
                  {walletSend.submitErrorMessage}
                </div>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="p-2">
            <div className="flex items-center justify-between gap-3">
              <span className="font-bold">Deposit address</span>
              <button
                type="button"
                className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
                disabled={!canRequestQuote || isFetchingDepositInfo}
                onClick={onRefreshDepositInfo}
              >
                {isFetchingDepositInfo ? 'Loading…' : 'Refresh'}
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
                    {isFetchingDepositInfo ? 'Loading…' : '—'}
                  </div>
                )}
              </div>

              <div className="grid gap-2">
                <CopyValueRow
                  value={depositAddress}
                  placeholder={
                    isFetchingDepositInfo
                      ? 'Loading…'
                      : canRequestQuote
                        ? 'Connect to load your deposit address.'
                        : 'Select a token and chain to load your deposit address.'
                  }
                  valueTestId="deposit-address"
                  buttonTitle="Copy address"
                />

                {depositMemo ? (
                  <div className="border border-ink p-2">
                    <div className="text-t9 font-bold">Memo</div>
                    <div className="mt-1">
                      <CopyValueRow
                        value={depositMemo}
                        buttonTitle="Copy memo"
                      />
                    </div>
                  </div>
                ) : null}

                {minimumDepositFormatted ? (
                  <div className="text-t9 text-muted">
                    Minimum deposit:{' '}
                    <span className="font-mono tabular-nums text-ink">
                      {minimumDepositFormatted}
                    </span>
                  </div>
                ) : null}

                {depositInfoErrorMessage ? (
                  <div className="t-panel text-red-700">
                    {depositInfoErrorMessage}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
