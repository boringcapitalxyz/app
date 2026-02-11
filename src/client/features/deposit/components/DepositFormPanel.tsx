import {
  Radio,
  RadioGroup,
  Tab,
  TabGroup,
  TabList,
  TabPanel,
  TabPanels,
} from '@headlessui/react'

import { DepositDetailsPanel } from './DepositDetailsPanel'
import type { DepositQuote } from '@/client/features/deposit/types'

import { BasketAmountInput } from '@/client/features/orders/components/BasketOrderPanel'
import { CopyValueRow } from '@/client/ui/components/CopyValueRow'
import { TokenSymbolTabs } from '@/client/ui/components/TokenSymbolTabs'
import {
  getChainAbbrFromSlug,
  getChainIconSrcFromSlug,
} from '@/client/ui/lib/chainDisplay'

type OriginChainOption = { slug: string; label: string }
type SymbolOption = { symbol: string; icon?: string }
type WalletSendState = {
  onSend: () => void
  onSelectAmountPreset: (preset: '25' | '50' | 'max') => void
  isSending: boolean
  canSend: boolean
  selectedTokenSymbol: string
  selectedTokenIcon?: string
  presetAmounts: { pct25: string; pct50: string; max: string } | null
  isLoadingMaxAmount: boolean
  maxAmountErrorMessage?: string | null
  amountErrorMessage?: string | null
  walletErrorMessage?: string | null
  submitErrorMessage?: string
  txHash?: string | null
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
  const quoteDeadline = quote?.deadline ?? null

  return (
    <section className="t-panel">
      <h1 className="t-panel-title">DEPOSIT</h1>

      <div className="mt-4 grid gap-3 text-t10">
        <div className="text-t9 text-muted">
          {walletSend
            ? 'Select a chain to get a deposit address, then optionally SEND from your connected wallet.'
            : 'Select a chain to get a deposit address, then send USDC/USDT from any wallet or exchange on that chain.'}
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
                const iconSrc = getChainIconSrcFromSlug(c.slug, {
                  selected: isSelected,
                  fallback: '/static/icons/wallets/wallet-connect.svg',
                })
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
          <TabGroup defaultIndex={1}>
            <TabList className="inline-flex border border-ink bg-paper">
              <Tab
                className={({ selected }) =>
                  [
                    'px-2 py-1 text-t10 font-bold uppercase tracking-wide',
                    'focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ink',
                    'border-r border-ink',
                    selected ? 'bg-ink text-paper' : 'bg-paper text-ink',
                  ].join(' ')
                }
              >
                QR code
              </Tab>
              <Tab
                className={({ selected }) =>
                  [
                    'px-2 py-1 text-t10 font-bold uppercase tracking-wide',
                    'focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ink',
                    selected ? 'bg-ink text-paper' : 'bg-paper text-ink',
                  ].join(' ')
                }
              >
                Send from wallet
              </Tab>
            </TabList>

            <TabPanels className="mt-2">
              <TabPanel>
                <DepositDetailsPanel
                  canQuote={canQuote}
                  canRequestQuote={canRequestQuote}
                  depositAddress={depositAddress}
                  depositMemo={depositMemo}
                  isQuoting={isQuoting}
                  minimumDepositFormatted={minimumDepositFormatted}
                  onQuote={onQuote}
                  quoteDeadline={quoteDeadline}
                  quoteErrorMessage={quoteErrorMessage}
                />
              </TabPanel>

              <TabPanel>
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-bold">Send from wallet</span>
                    <button
                      type="button"
                      className="t-btn t-btn-primary disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={!walletSend.canSend || walletSend.isSending}
                      onClick={walletSend.onSend}
                    >
                      {walletSend.isSending ? 'SENDING…' : 'SEND'}
                    </button>
                  </div>

                  <div className="mt-2 grid gap-2">
                    <label className="flex flex-col gap-1">
                      <span className="font-bold">Amount</span>
                      <div className="t-panel focus-within:outline focus-within:outline-1 focus-within:outline-offset-2 focus-within:outline-ink">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
                          <BasketAmountInput
                            inputMode="decimal"
                            placeholder="0.00"
                            value={amount}
                            onChange={(e) => onAmountChange(e.target.value)}
                            aria-label="Deposit amount"
                          />
                          <div
                            className="flex items-center justify-end sm:justify-start"
                            role="status"
                            aria-label="Selected token"
                          >
                            <div className="t-input inline-flex items-center gap-1 text-t10 font-bold uppercase tracking-wide">
                              {walletSend.selectedTokenIcon ? (
                                <img
                                  src={walletSend.selectedTokenIcon}
                                  alt=""
                                  className="h-4 w-4 object-contain"
                                />
                              ) : null}
                              <span>
                                {walletSend.selectedTokenSymbol || 'TOKEN'}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </label>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-t9 text-muted">
                      <div>
                        Max:{' '}
                        <span className="font-mono tabular-nums text-ink">
                          {walletSend.presetAmounts?.max ??
                            (walletSend.isLoadingMaxAmount ? 'Loading…' : '—')}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="t-btn"
                          disabled={
                            !walletSend.presetAmounts?.pct25 ||
                            walletSend.isLoadingMaxAmount ||
                            Boolean(walletSend.maxAmountErrorMessage)
                          }
                          onClick={() => walletSend.onSelectAmountPreset('25')}
                          title="Set amount to 25% of wallet balance"
                        >
                          25%
                        </button>
                        <button
                          type="button"
                          className="t-btn"
                          disabled={
                            !walletSend.presetAmounts?.pct50 ||
                            walletSend.isLoadingMaxAmount ||
                            Boolean(walletSend.maxAmountErrorMessage)
                          }
                          onClick={() => walletSend.onSelectAmountPreset('50')}
                          title="Set amount to 50% of wallet balance"
                        >
                          50%
                        </button>
                        <button
                          type="button"
                          className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
                          disabled={
                            !walletSend.presetAmounts?.max ||
                            walletSend.isLoadingMaxAmount ||
                            Boolean(walletSend.maxAmountErrorMessage)
                          }
                          onClick={() => walletSend.onSelectAmountPreset('max')}
                          title="Use full wallet balance"
                        >
                          MAX
                        </button>
                      </div>
                    </div>

                    {walletSend.maxAmountErrorMessage ? (
                      <div className="t-panel text-red-700">
                        {walletSend.maxAmountErrorMessage}
                      </div>
                    ) : null}

                    {walletSend.amountErrorMessage ? (
                      <div className="t-panel text-red-700">
                        {walletSend.amountErrorMessage}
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
              </TabPanel>
            </TabPanels>
          </TabGroup>
        ) : (
          <DepositDetailsPanel
            canQuote={canQuote}
            canRequestQuote={canRequestQuote}
            depositAddress={depositAddress}
            depositMemo={depositMemo}
            isQuoting={isQuoting}
            minimumDepositFormatted={minimumDepositFormatted}
            onQuote={onQuote}
            quoteDeadline={quoteDeadline}
            quoteErrorMessage={quoteErrorMessage}
          />
        )}
      </div>
    </section>
  )
}
