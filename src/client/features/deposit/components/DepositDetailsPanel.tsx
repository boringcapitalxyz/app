import { QRCodeSVG } from 'qrcode.react'
import { useRelativeDeadline } from './useRelativeDeadline'

import { Address } from '@/client/ui/components/Address'
import { CopyValueRow } from '@/client/ui/components/CopyValueRow'
import { TokenAmount } from '@/client/ui/components/TokenAmount'

export function DepositDetailsPanel({
  canQuote,
  canRequestQuote,
  depositAddress,
  depositMemo,
  isQuoting,
  minimumDepositFormatted,
  onQuote,
  quoteDeadline,
  quoteErrorMessage,
}: {
  canQuote: boolean
  canRequestQuote: boolean
  depositAddress: string | null
  depositMemo: string | null
  isQuoting: boolean
  minimumDepositFormatted: string | null
  onQuote: () => void
  quoteDeadline: string | null
  quoteErrorMessage?: string
}) {
  const relativeQuoteDeadline = useRelativeDeadline(quoteDeadline)

  return (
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
                  : canQuote
                    ? 'Click quote to generate your deposit address.'
                    : 'Connect a wallet to quote (origin-chain wallet not required).'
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

          {minimumDepositFormatted ? (
            <div className="text-t9 text-muted">
              Minimum accepted:{' '}
              <span className="font-mono tabular-nums text-ink">
                <TokenAmount value={minimumDepositFormatted} />
              </span>
            </div>
          ) : null}

          {relativeQuoteDeadline ? (
            <div className="text-t9 text-muted">
              Expires:{' '}
              <span
                className="font-mono tabular-nums text-ink"
                title={quoteDeadline ?? undefined}
              >
                {relativeQuoteDeadline}
              </span>
            </div>
          ) : null}

          {quoteErrorMessage ? (
            <div className="t-panel text-red-700">{quoteErrorMessage}</div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
