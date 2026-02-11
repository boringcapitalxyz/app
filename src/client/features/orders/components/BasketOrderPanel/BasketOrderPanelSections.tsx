import { useEffect, useId, useRef, useState } from 'react'
import { getWalletTypeLabel } from './basketOrderPanelShared'
import type { ReactNode } from 'react'

import type { StatusTone } from './basketOrderPanelShared'

import type { SupportedFundingWalletType } from '@/client/features/orders/types'
import { Address } from '@/client/ui/components/Address'
import {
  getChainAbbrFromSlug,
  getChainIconSrcFromSlug,
} from '@/client/ui/lib/chainDisplay'
import { getChainLabelFromSlug } from '@/shared/domain/assetId'
import { formatBaseUnits } from '@/shared/domain/units'

type InfoTooltipProps = {
  label: string
  children: ReactNode
}

function InfoTooltip({ label, children }: InfoTooltipProps) {
  const id = useId()

  return (
    <span className="group relative inline-flex">
      <button
        type="button"
        aria-label={label}
        aria-describedby={id}
        className={[
          'border border-ink bg-paper px-1 py-0.5 text-t9 font-bold leading-none text-muted',
          'focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ink',
          'hover:text-ink',
        ].join(' ')}
      >
        (i)
      </button>
      <div
        id={id}
        role="tooltip"
        className={[
          'pointer-events-none absolute right-0 top-full z-30 mt-1 w-max max-w-[260px] border border-ink bg-paper p-2 text-t9 text-ink opacity-0',
          'group-hover:pointer-events-auto group-hover:opacity-100',
          'group-focus-within:pointer-events-auto group-focus-within:opacity-100',
        ].join(' ')}
      >
        {children}
      </div>
    </span>
  )
}

type CopyButtonProps = {
  value: string | null | undefined
  label: string
}

function CopyButton({ value, label }: CopyButtonProps) {
  const [copied, setCopied] = useState(false)
  const timeoutRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        window.clearTimeout(timeoutRef.current)
        timeoutRef.current = null
      }
    }
  }, [])

  return (
    <button
      type="button"
      className="t-btn"
      disabled={!value}
      title={copied ? 'Copied' : label}
      onClick={() => {
        const raw = value?.trim() ?? ''
        if (!raw) return

        void (async () => {
          try {
            await navigator.clipboard.writeText(raw)
            setCopied(true)
            if (timeoutRef.current) {
              window.clearTimeout(timeoutRef.current)
            }
            timeoutRef.current = window.setTimeout(() => {
              setCopied(false)
              timeoutRef.current = null
            }, 1200)
          } catch {
            // no-op
          }
        })()
      }}
    >
      {copied ? 'COPIED' : 'COPY'}
    </button>
  )
}

export function StatusBanner({
  tone,
  children,
}: {
  tone: StatusTone
  children: ReactNode
}) {
  return (
    <div
      className={[
        't-panel text-t9',
        tone === 'error' ? 'text-red-700' : 'text-muted',
      ].join(' ')}
    >
      {children}
    </div>
  )
}

type SignerDetailsProps = {
  connectedSigners: Array<SupportedFundingWalletType>
  signerChainType: SupportedFundingWalletType | null
  onSelectSigner: (type: SupportedFundingWalletType) => void
  signerDisplayAddress: string | null
  signerAddress: string | null
  intentsAccountId: string | null
  intentsIsLoading: boolean
  intentsErrorMessage: string | null
}

export function SignerDetails({
  connectedSigners,
  signerChainType,
  onSelectSigner,
  signerDisplayAddress,
  signerAddress,
  intentsAccountId,
  intentsIsLoading,
  intentsErrorMessage,
}: SignerDetailsProps) {
  return (
    <details className="text-t10">
      <summary className="t-link cursor-pointer select-none font-bold focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ink">
        Signer
      </summary>

      {connectedSigners.length > 1 ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {connectedSigners.map((type) => (
            <button
              key={type}
              type="button"
              className={[
                't-btn',
                type === signerChainType ? 't-btn-primary' : '',
              ].join(' ')}
              onClick={() => onSelectSigner(type)}
            >
              {getWalletTypeLabel(type)}
            </button>
          ))}
        </div>
      ) : signerChainType ? (
        <div className="mt-2 text-t9 text-muted">
          Using:{' '}
          <span className="font-bold">
            {getWalletTypeLabel(signerChainType)}
          </span>
        </div>
      ) : null}

      <div className="mt-3 grid gap-2 text-t9">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold">Wallet</span>
          <span className="flex items-center gap-2">
            <Address address={signerDisplayAddress} />
            <CopyButton value={signerAddress} label="Copy wallet address" />
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold">Intents</span>
          <span className="flex items-center gap-2">
            <Address address={intentsAccountId} />
            <CopyButton value={intentsAccountId} label="Copy Intents account" />
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold">Balances</span>
          <span className="text-muted">
            {intentsIsLoading
              ? 'FETCHING…'
              : intentsErrorMessage
                ? 'UNAVAILABLE'
                : 'READY'}
          </span>
        </div>
      </div>
    </details>
  )
}

export type FundingTokenBalance = {
  token: {
    id: string
    blockchain: string
    decimals: number
  }
  balanceBaseNative: bigint
  balanceBaseCanonical: bigint
}

type SourcesBalancesDetailsProps = {
  signerChainType: SupportedFundingWalletType | null
  signerAddress: string | null
  intentsIsLoading: boolean
  intentsErrorMessage: string | null
  fundingSymbol: string
  canonicalFundingDecimals: number | null
  positiveTokenBalances: Array<FundingTokenBalance>
  hasMixedFundingDecimals: boolean
}

export function SourcesBalancesDetails({
  signerChainType,
  signerAddress,
  intentsIsLoading,
  intentsErrorMessage,
  fundingSymbol,
  canonicalFundingDecimals,
  positiveTokenBalances,
  hasMixedFundingDecimals,
}: SourcesBalancesDetailsProps) {
  return (
    <details className="text-t10">
      <summary className="t-link cursor-pointer select-none font-bold focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ink">
        Sources &amp; per-chain balances
      </summary>

      {!signerChainType || !signerAddress ? (
        <div className="mt-2 text-t9 text-muted">
          Connect an EVM, Solana, NEAR, or Passkey wallet to view balances.
        </div>
      ) : intentsIsLoading ? (
        <div className="mt-2 text-t9 text-muted">
          Fetching Intents balances…
        </div>
      ) : intentsErrorMessage ? (
        <div className="mt-2 text-t9 text-red-700">
          Intents balances unavailable
        </div>
      ) : !fundingSymbol || canonicalFundingDecimals === null ? (
        <div className="mt-2 text-t9 text-muted">
          Select a funding asset to view sources.
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          <div className="w-full border border-ink bg-paper text-t9">
            <div className="flex items-center justify-between gap-3 border-b border-ink px-2 py-1 font-bold uppercase tracking-wide text-muted">
              <div>Chain</div>
              <div className="font-mono">Usable/Balance</div>
            </div>

            {positiveTokenBalances.length === 0 ? (
              <div className="px-2 py-1 text-muted">
                No balance on any chain.
              </div>
            ) : (
              positiveTokenBalances.map(
                ({ token, balanceBaseNative, balanceBaseCanonical }) => {
                  const chainLabel = getChainLabelFromSlug(token.blockchain)
                  const chainAbbr = getChainAbbrFromSlug(token.blockchain)
                  const iconSrc = getChainIconSrcFromSlug(token.blockchain, {
                    fallback: '/static/icons/wallets/wallet-connect.svg',
                  })

                  const usableFormatted = formatBaseUnits(
                    balanceBaseCanonical,
                    canonicalFundingDecimals,
                  )
                  const balanceFormatted = formatBaseUnits(
                    balanceBaseNative,
                    token.decimals,
                  )

                  return (
                    <div
                      key={token.id}
                      className="flex items-center justify-between gap-3 border-b border-ink px-2 py-1 last:border-b-0"
                    >
                      <div
                        className="flex min-w-0 items-center gap-2"
                        title={chainLabel}
                      >
                        {iconSrc ? (
                          <img
                            src={iconSrc}
                            alt=""
                            className="h-4 w-4 object-contain"
                          />
                        ) : null}
                        <span className="truncate font-bold uppercase tracking-wide">
                          {chainAbbr}
                        </span>
                      </div>

                      <div className="flex items-center justify-end gap-1">
                        <span className="font-mono tabular-nums">
                          {usableFormatted}/{balanceFormatted}
                        </span>
                        <InfoTooltip label={`Details for ${chainLabel}`}>
                          <div className="grid gap-1">
                            <div className="font-bold">{chainLabel}</div>
                            <div className="flex items-center justify-between gap-4">
                              <span className="text-muted">Decimals</span>
                              <span className="font-mono tabular-nums">
                                {token.decimals}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-4">
                              <span className="text-muted">Balance</span>
                              <span className="font-mono tabular-nums">
                                {balanceFormatted}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-4">
                              <span className="text-muted">Usable</span>
                              <span className="font-mono tabular-nums">
                                {usableFormatted}
                              </span>
                            </div>
                            <div className="mt-1 text-muted">
                              Usable uses {canonicalFundingDecimals} dp (min
                              across chains).
                            </div>
                          </div>
                        </InfoTooltip>
                      </div>
                    </div>
                  )
                },
              )
            )}
          </div>

          {hasMixedFundingDecimals ? (
            <div className="text-t9 text-muted">
              Totals and allocations use {canonicalFundingDecimals} decimals
              (minimum across chains). “Usable” amounts are rounded down per
              chain.
            </div>
          ) : null}
        </div>
      )}
    </details>
  )
}
