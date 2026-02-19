import { useEffect, useState } from 'react'
import {
  Dialog,
  DialogBackdrop,
  DialogPanel,
  DialogTitle,
} from '@headlessui/react'

import type { InvestmentRow } from '@/shared/domain/types'
import { Identifier } from '@/client/ui/components/Identifier'
import { TokenSymbolTabs } from '@/client/ui/components/TokenSymbolTabs'

export type ExitToSymbol = 'USDC' | 'USDT'

export type ExitSymbolOption = { symbol: ExitToSymbol; icon?: string }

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

export function ExitInvestmentDialog(props: {
  investment: InvestmentRow | null
  onClose: () => void
  onConfirm?: (args: ExitInvestmentDialogConfirmArgs) => void | Promise<void>
  defaultExitToSymbol?: ExitToSymbol
  symbolOptions: Array<ExitSymbolOption>
  isSubmitting?: boolean
  errorMessage?: string | null
  confirmDisabledReason?: string | null
}) {
  const defaultExitToSymbol = props.defaultExitToSymbol ?? 'USDC'
  const investment = props.investment

  const symbolOptions = props.symbolOptions
  const availableSymbols = symbolOptions.map((o) => o.symbol)
  const availableSymbolsKey = availableSymbols.join('|')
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
    setExitToSymbol(
      preferredExitToSymbol({ defaultExitToSymbol, availableSymbols }),
    )
  }, [availableSymbolsKey, defaultExitToSymbol, investment?.investmentId])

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
                          setExitToSymbol(next === 'USDT' ? 'USDT' : 'USDC')
                        }}
                        testId="exit-investment-symbol"
                      />
                    )}
                  </div>

                  <div className="t-panel text-t9 text-muted">
                    Small legs that cannot be quoted may be skipped during exit.
                    Remaining dust stays in Intents.
                  </div>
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
