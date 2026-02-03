import {
  Radio,
  RadioGroup,
  Tab,
  TabGroup,
  TabList,
  TabPanel,
  TabPanels,
} from '@headlessui/react'

import type { DepositToken } from '../types'

import { getChainSlugFromAssetId } from '@/shared/domain/assetId'

type OriginChainOption = { slug: string; label: string }
type SymbolOption = { symbol: string; icon?: string }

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
  quoteErrorMessage,
  slippageBps,
  symbol,
  symbolOptions,
}: {
  symbol: string
  symbolOptions: Array<SymbolOption>
  canRequestQuote: boolean
  originChainSlug: string
  originChainOptions: Array<OriginChainOption>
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
  const selectedSymbolIndex = symbolOptions.findIndex(
    (s) => s.symbol === symbol,
  )
  const selectedTabIndex = selectedSymbolIndex >= 0 ? selectedSymbolIndex : 0

  return (
    <section className="t-panel">
      <h1 className="t-panel-title">DEPOSIT</h1>

      <div className="mt-4 grid gap-3 text-t10">
        <div className="text-t9 text-muted">
          Create a 1Click deposit quote to fund an Intents account (USDC/USDT
          only).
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
            <TabGroup
              selectedIndex={selectedTabIndex}
              onChange={(idx) => {
                const next = symbolOptions.at(idx)?.symbol
                if (next) onSymbolChange(next)
              }}
            >
              <TabList
                className="inline-flex flex-wrap border border-ink bg-paper"
                data-testid="deposit-token-symbol"
              >
                {symbolOptions.map((s, idx) => (
                  <Tab
                    key={s.symbol}
                    data-testid={`deposit-token-symbol-${s.symbol}`}
                    className={({ selected }) =>
                      [
                        'flex items-center gap-1 px-2 py-1 text-t10 font-bold uppercase tracking-wide',
                        'focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ink',
                        idx === symbolOptions.length - 1
                          ? ''
                          : 'border-r border-ink',
                        selected ? 'bg-ink text-paper' : 'bg-paper text-ink',
                      ].join(' ')
                    }
                  >
                    {idx === symbolOptions.length - 1 ? (
                      <>
                        <span>{s.symbol}</span>
                        {s.icon ? (
                          <img
                            src={s.icon}
                            alt=""
                            className="h-4 w-4 object-contain"
                          />
                        ) : null}
                      </>
                    ) : (
                      <>
                        {s.icon ? (
                          <img
                            src={s.icon}
                            alt=""
                            className="h-4 w-4 object-contain"
                          />
                        ) : null}
                        <span>{s.symbol}</span>
                      </>
                    )}
                  </Tab>
                ))}
              </TabList>
              <TabPanels className="sr-only">
                {symbolOptions.map((s) => (
                  <TabPanel key={s.symbol}>{s.symbol}</TabPanel>
                ))}
              </TabPanels>
            </TabGroup>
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

        <div className="flex flex-col gap-1">
          <span className="font-bold">To (Intents)</span>
          <div className="t-input flex items-center gap-2">
            {destinationToken ? (
              (() => {
                const chainSlug = getChainSlugFromAssetId(destinationToken.id)
                const chainSymbol = chainSlug
                  ? getChainAbbrFromSlug(chainSlug)
                  : ''
                const chainIconSrc = chainSlug
                  ? getChainIconSrcFromSlug(chainSlug, false)
                  : null

                return (
                  <>
                    {destinationToken.icon ? (
                      <img
                        src={destinationToken.icon}
                        alt=""
                        className="h-4 w-4 shrink-0 object-contain"
                      />
                    ) : null}
                    <span className="min-w-0 truncate font-bold">
                      {destinationToken.symbol}
                    </span>
                    {chainIconSrc && chainSymbol ? (
                      <>
                        <span className="text-muted">|</span>
                        <img
                          src={chainIconSrc}
                          alt=""
                          className="h-4 w-4 shrink-0 object-contain"
                        />
                        <span className="text-muted">{chainSymbol}</span>
                      </>
                    ) : chainSymbol ? (
                      <>
                        <span className="text-muted">|</span>
                        <span className="text-muted">{chainSymbol}</span>
                      </>
                    ) : null}
                  </>
                )
              })()
            ) : (
              <span className="text-muted">No Intents asset available</span>
            )}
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
