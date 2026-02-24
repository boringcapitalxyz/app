import { useEffect, useMemo, useState } from 'react'
import {
  Dialog,
  DialogBackdrop,
  DialogPanel,
  DialogTitle,
} from '@headlessui/react'

import type {
  InvestmentRow,
  QuotePreview as QuotePreviewType,
} from '@/shared/domain/types'
import { QuotePreview } from '@/client/features/orders/components/QuotePreview'
import { Identifier } from '@/client/ui/components/Identifier'
import { QuoteTokenLabel } from '@/client/ui/components/QuoteTokenLabel'
import { TokenSymbolTabs } from '@/client/ui/components/TokenSymbolTabs'

export type ExitToSymbol = 'USDC' | 'USDT'

export type ExitSymbolOption = { symbol: ExitToSymbol; icon?: string }
export type ExitSkippedLeg = {
  assetId: string
  symbol?: string
  icon?: string
  amountBase: string
  weightBps: number
  reason: string
}

export type ExitInvestmentDialogConfirmArgs =
  | {
      intent: 'EXIT'
      investment: InvestmentRow
      exitToSymbol: ExitToSymbol
    }
  | {
      intent: 'CLOSE_OPEN'
      investment: InvestmentRow
    }

function preferredExitToSymbol(args: {
  defaultExitToSymbol: ExitToSymbol
  availableSymbols: Array<string>
}): ExitToSymbol {
  if (args.availableSymbols.includes(args.defaultExitToSymbol)) {
    return args.defaultExitToSymbol
  }
  return args.availableSymbols.includes('USDT') ? 'USDT' : 'USDC'
}

function renderSkippedLegReason(reason: string): string {
  if (reason === 'TOO_SMALL_OR_UNROUTABLE') {
    return 'Amount too low or unroutable on current bridge routes.'
  }
  return reason
}

export function ExitInvestmentDialog(props: {
  investment: InvestmentRow | null
  onClose: () => void
  onConfirm?: (args: ExitInvestmentDialogConfirmArgs) => void | Promise<void>
  defaultExitToSymbol?: ExitToSymbol
  symbolOptions: Array<ExitSymbolOption>
  isSubmitting?: boolean
  errorMessage?: string | null
  confirmDisabledReason?: string | null
  onExitToSymbolChange?: (symbol: ExitToSymbol) => void
  isQuoteLoading?: boolean
  quoteErrorMessage?: string | null
  exitQuotePreview?: QuotePreviewType | null
  skippedLegs?: Array<ExitSkippedLeg>
}) {
  const defaultExitToSymbol = props.defaultExitToSymbol ?? 'USDC'
  const investment = props.investment
  const skippedLegs = props.skippedLegs ?? []

  const symbolOptions = props.symbolOptions
  const availableSymbols = useMemo(
    () => symbolOptions.map((o) => o.symbol),
    [symbolOptions],
  )
  const isOpenDraft = investment?.status === 'OPEN'

  const isSubmitting = Boolean(props.isSubmitting)
  const confirmDisabled =
    isSubmitting ||
    (!isOpenDraft && symbolOptions.length === 0) ||
    Boolean(props.confirmDisabledReason)

  const [exitToSymbol, setExitToSymbol] = useState<ExitToSymbol>(() =>
    preferredExitToSymbol({ defaultExitToSymbol, availableSymbols }),
  )

  useEffect(() => {
    if (!investment) return
    const next = preferredExitToSymbol({
      defaultExitToSymbol,
      availableSymbols,
    })
    setExitToSymbol(next)
    props.onExitToSymbolChange?.(next)
  }, [
    availableSymbols,
    defaultExitToSymbol,
    investment?.investmentId,
    props.onExitToSymbolChange,
  ])

  const isOpen = Boolean(investment)

  return (
    <Dialog
      open={isOpen}
      onClose={() => {
        if (isSubmitting) return
        props.onClose()
      }}
      className="relative z-[95]"
    >
      <DialogBackdrop className="fixed inset-0 bg-ink/40" />
      <div className="fixed inset-0 flex w-screen items-end justify-center p-3 sm:items-center">
        <DialogPanel className="w-full max-w-md border border-ink bg-paper p-3">
          <div className="flex items-start justify-between gap-3">
            <DialogTitle className="text-t12 font-bold">
              {isOpenDraft ? 'CLOSE INVESTMENT' : 'EXIT POSITION'}
            </DialogTitle>
            <button
              type="button"
              className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
              disabled={isSubmitting}
              onClick={props.onClose}
            >
              ✕
            </button>
          </div>

          {investment ? (
            <div className="mt-3 space-y-3 text-t10">
              <div className="t-panel text-t9 text-muted">
                {isOpenDraft ? 'Close' : 'Exit'}{' '}
                <span className="font-bold text-ink">
                  {investment.bucketName}
                </span>{' '}
                (investment{' '}
                <Identifier
                  value={investment.investmentId}
                  className="text-ink"
                />
                )
              </div>

              {isOpenDraft ? (
                <div className="t-panel text-t9 text-muted">
                  This draft has not been funded yet. Closing removes it from
                  your investment list.
                </div>
              ) : (
                <>
                  <div className="flex flex-col gap-1">
                    <span className="font-bold">Exit to</span>
                    {symbolOptions.length === 0 ? (
                      <div
                        className="t-input text-muted"
                        data-testid="exit-investment-symbol"
                      >
                        No tokens available
                      </div>
                    ) : (
                      <TokenSymbolTabs
                        value={exitToSymbol}
                        options={symbolOptions}
                        onChange={(next) => {
                          const resolved = next === 'USDT' ? 'USDT' : 'USDC'
                          setExitToSymbol(resolved)
                          props.onExitToSymbolChange?.(resolved)
                        }}
                        testId="exit-investment-symbol"
                      />
                    )}
                  </div>

                  {props.isQuoteLoading ? (
                    <div className="t-panel text-t9 text-muted">
                      Loading exit quote…
                    </div>
                  ) : props.quoteErrorMessage ? (
                    <div className="t-panel text-t9">
                      <span className="font-bold">QUOTE ERROR:</span>{' '}
                      {props.quoteErrorMessage}
                    </div>
                  ) : props.exitQuotePreview ? (
                    <QuotePreview preview={props.exitQuotePreview} />
                  ) : null}

                  {props.exitQuotePreview ? (
                    skippedLegs.length > 0 ? (
                      <section className="t-panel text-t9">
                        <h2 className="t-panel-title">
                          SKIPPED LEGS (DUST STAYS IN INTENTS)
                        </h2>
                        <ul className="mt-2 space-y-2">
                          {skippedLegs.map((leg) => (
                            <li
                              key={`${leg.assetId}:${leg.reason}`}
                              className="border border-ink p-2"
                            >
                              <div className="flex items-center justify-between gap-3">
                                <QuoteTokenLabel
                                  assetId={leg.assetId}
                                  symbol={leg.symbol}
                                  icon={leg.icon}
                                  className="font-bold"
                                />
                                <span className="text-muted">
                                  base: {leg.amountBase}
                                </span>
                              </div>
                              <div className="mt-1 text-muted">
                                {renderSkippedLegReason(leg.reason)}
                              </div>
                            </li>
                          ))}
                        </ul>
                      </section>
                    ) : (
                      <div className="t-panel text-t9 text-muted">
                        All legs routable at current amounts.
                      </div>
                    )
                  ) : null}
                </>
              )}

              {props.errorMessage ? (
                <div className="t-panel text-t9">
                  <span className="font-bold">ERROR:</span> {props.errorMessage}
                </div>
              ) : null}

              {props.confirmDisabledReason ? (
                <div className="t-panel text-t9 text-muted">
                  {props.confirmDisabledReason}
                </div>
              ) : null}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="t-btn t-btn-primary disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={confirmDisabled}
                  onClick={() => {
                    if (isOpenDraft) {
                      props.onConfirm?.({
                        intent: 'CLOSE_OPEN',
                        investment,
                      })
                      return
                    }
                    props.onConfirm?.({
                      intent: 'EXIT',
                      investment,
                      exitToSymbol,
                    })
                  }}
                >
                  {isSubmitting
                    ? isOpenDraft
                      ? 'CLOSING…'
                      : 'EXITING…'
                    : isOpenDraft
                      ? 'CLOSE INVESTMENT'
                      : `EXIT TO ${exitToSymbol}`}
                </button>
                <button
                  type="button"
                  className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={isSubmitting}
                  onClick={props.onClose}
                >
                  CANCEL
                </button>
              </div>
            </div>
          ) : null}
        </DialogPanel>
      </div>
    </Dialog>
  )
}
