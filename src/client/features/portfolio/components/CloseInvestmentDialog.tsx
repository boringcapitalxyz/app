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
import type { PreparedOrderLifecyclePhase } from '@/client/features/orders/hooks/usePreparedOrderLifecycle'
import type { CloseEligibilityIssue } from '@/client/features/portfolio/hooks/useCloseEligibility'
import type { PresentedAppError } from '@/client/ui/state/errorPresenter'
import { getCloseEligibilityIssueMessage } from '@/client/features/portfolio/hooks/useCloseEligibility'
import { OrderExecutionStatusPanel } from '@/client/features/orders/components/OrderExecutionStatusPanel'
import { QuotePreview } from '@/client/features/orders/components/QuotePreview'
import { AppErrorPanel } from '@/client/ui/components/AppErrorPanel'
import { Identifier } from '@/client/ui/components/Identifier'
import { QuoteTokenLabel } from '@/client/ui/components/QuoteTokenLabel'
import { InlineLoadingIndicator } from '@/client/ui/components/InlineLoadingIndicator'
import { TokenSymbolTabs } from '@/client/ui/components/TokenSymbolTabs'

export type CloseToSymbol = 'USDC' | 'USDT'
export type CloseSkippedLegReason = 'TOO_SMALL_OR_UNROUTABLE'
const CLOSE_SKIPPED_LEG_REASON_LABEL: Record<CloseSkippedLegReason, string> = {
  TOO_SMALL_OR_UNROUTABLE:
    'Amount too low or unroutable on current bridge routes.',
}

export type CloseSymbolOption = { symbol: CloseToSymbol; icon?: string }
export type CloseSkippedLeg = {
  assetId: string
  symbol?: string
  icon?: string
  amountBase: string
  weightBps: number
  reason: CloseSkippedLegReason
}

export type CloseInvestmentDialogConfirmArgs =
  | {
      intent: 'EXIT'
      investment: InvestmentRow
      closeToSymbol: CloseToSymbol
    }
  | {
      intent: 'CLOSE_OPEN'
      investment: InvestmentRow
    }

export type CloseInvestmentDialogExecutionState = {
  phase: Exclude<PreparedOrderLifecyclePhase, 'IDLE'>
  orderId: string | null
  status: string | null
  updatedAt?: Date | null
  isRefreshing?: boolean
  error?: PresentedAppError | null
  linkedInvestmentId?: string | null
}

function preferredCloseToSymbol(args: {
  defaultCloseToSymbol: CloseToSymbol
  availableSymbols: Array<string>
}): CloseToSymbol {
  if (args.availableSymbols.includes(args.defaultCloseToSymbol)) {
    return args.defaultCloseToSymbol
  }
  return args.availableSymbols.includes('USDT') ? 'USDT' : 'USDC'
}

function renderSkippedLegReason(reason: CloseSkippedLegReason): string {
  return CLOSE_SKIPPED_LEG_REASON_LABEL[reason]
}

export function CloseInvestmentDialog(props: {
  investment: InvestmentRow | null
  onClose: () => void
  onConfirm?: (args: CloseInvestmentDialogConfirmArgs) => void | Promise<void>
  defaultCloseToSymbol?: CloseToSymbol
  symbolOptions: Array<CloseSymbolOption>
  isSubmitting?: boolean
  error?: CloseEligibilityIssue | null
  confirmDisabledIssue?: CloseEligibilityIssue | null
  onCloseToSymbolChange?: (symbol: CloseToSymbol) => void
  isQuoteLoading?: boolean
  quoteError?: PresentedAppError | null
  closeQuotePreview?: QuotePreviewType | null
  skippedLegs?: Array<CloseSkippedLeg>
  execution?: CloseInvestmentDialogExecutionState | null
}) {
  const defaultCloseToSymbol = props.defaultCloseToSymbol ?? 'USDC'
  const investment = props.investment
  const skippedLegs = props.skippedLegs ?? []

  const symbolOptions = props.symbolOptions
  const availableSymbols = useMemo(
    () => symbolOptions.map((o) => o.symbol),
    [symbolOptions],
  )
  const isOpenDraft = investment?.status === 'OPEN'

  const isSubmitting = Boolean(props.isSubmitting)
  const execution = props.execution ?? null
  const isExecutionMode = Boolean(execution)
  const isExecutionDismissLocked =
    execution?.phase === 'SUBMITTING' || execution?.phase === 'TRACKING'
  const isDialogBusy = isSubmitting || isExecutionDismissLocked
  const confirmDisabled =
    isSubmitting ||
    (!isOpenDraft && symbolOptions.length === 0) ||
    Boolean(props.confirmDisabledIssue)

  const [closeToSymbol, setCloseToSymbol] = useState<CloseToSymbol>(() =>
    preferredCloseToSymbol({ defaultCloseToSymbol, availableSymbols }),
  )

  useEffect(() => {
    if (!investment) return
    const next = preferredCloseToSymbol({
      defaultCloseToSymbol,
      availableSymbols,
    })
    setCloseToSymbol(next)
    props.onCloseToSymbolChange?.(next)
  }, [
    availableSymbols,
    defaultCloseToSymbol,
    investment?.investmentId,
    props.onCloseToSymbolChange,
  ])

  const isOpen = Boolean(investment)

  return (
    <Dialog
      open={isOpen}
      onClose={() => {
        if (isDialogBusy) return
        props.onClose()
      }}
      className="relative z-[95]"
    >
      <DialogBackdrop className="fixed inset-0 bg-ink/40" />
      <div className="fixed inset-0 flex w-screen items-end justify-center p-3 sm:items-center">
        <DialogPanel className="w-full max-w-md border border-ink bg-paper p-3">
          <div className="flex items-start justify-between gap-3">
            <DialogTitle className="text-t12 font-bold">
              {isOpenDraft ? 'CLOSE INVESTMENT' : 'CLOSE POSITION'}
            </DialogTitle>
            <button
              type="button"
              className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
              disabled={isDialogBusy}
              onClick={props.onClose}
            >
              ✕
            </button>
          </div>

          {investment ? (
            <div className="mt-3 space-y-3 text-t10">
              <div className="t-panel text-t9 text-muted">
                Close{' '}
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

              {isExecutionMode && execution ? (
                <>
                  <OrderExecutionStatusPanel
                    phase={execution.phase}
                    status={execution.status}
                    orderId={execution.orderId}
                    linkedInvestmentId={
                      execution.linkedInvestmentId ?? investment.investmentId
                    }
                    updatedAt={execution.updatedAt}
                    isRefreshing={execution.isRefreshing}
                    error={execution.error}
                  />

                  {execution.phase === 'TERMINAL' ? (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="t-btn t-btn-primary"
                        onClick={props.onClose}
                      >
                        CLOSE
                      </button>
                    </div>
                  ) : null}
                </>
              ) : (
                <>
                  {isOpenDraft ? (
                    <div className="t-panel text-t9 text-muted">
                      This draft has not been funded yet. Closing marks it as
                      closed and keeps it in your investment history.
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                          {symbolOptions.length === 0 ? (
                            <div
                              className="t-input flex-1 text-muted"
                              data-testid="close-investment-symbol"
                            >
                              No tokens available
                            </div>
                          ) : (
                            <div className="flex-1">
                              <TokenSymbolTabs
                                value={closeToSymbol}
                                options={symbolOptions}
                                onChange={(next) => {
                                  const resolved =
                                    next === 'USDT' ? 'USDT' : 'USDC'
                                  setCloseToSymbol(resolved)
                                  props.onCloseToSymbolChange?.(resolved)
                                }}
                                testId="close-investment-symbol"
                              />
                            </div>
                          )}
                          <InlineLoadingIndicator
                            isLoading={Boolean(
                              props.closeQuotePreview && props.isQuoteLoading,
                            )}
                            className="shrink-0"
                          />
                        </div>
                      </div>

                      {props.closeQuotePreview ? (
                        <>
                          <QuotePreview preview={props.closeQuotePreview} />

                          <details className="t-panel text-t9">
                            <summary className="cursor-pointer select-none font-bold">
                              advance
                            </summary>
                            <div className="mt-2">
                              {skippedLegs.length > 0 ? (
                                <section>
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
                                <div className="text-muted">
                                  All legs routable at current amounts.
                                </div>
                              )}
                            </div>
                          </details>
                        </>
                      ) : props.isQuoteLoading ? (
                        <div className="t-panel text-t9 text-muted">
                          Loading close quote…
                        </div>
                      ) : props.quoteError ? (
                        <AppErrorPanel
                          error={props.quoteError}
                          className="text-red-700"
                        />
                      ) : null}
                    </>
                  )}

                  {props.error ? (
                    props.error.kind === 'error' ? (
                      <AppErrorPanel
                        error={props.error.error}
                        className="text-red-700"
                      />
                    ) : (
                      <div className="t-panel text-t9">
                        <span className="font-bold">ERROR:</span>{' '}
                        {getCloseEligibilityIssueMessage(props.error)}
                      </div>
                    )
                  ) : null}

                  {props.confirmDisabledIssue ? (
                    <div className="t-panel text-t9 text-muted">
                      {getCloseEligibilityIssueMessage(
                        props.confirmDisabledIssue,
                      )}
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
                          closeToSymbol,
                        })
                      }}
                    >
                      {isSubmitting
                        ? 'CLOSING…'
                        : isOpenDraft
                          ? 'CLOSE INVESTMENT'
                          : `CLOSE TO ${closeToSymbol}`}
                    </button>
                    <button
                      type="button"
                      className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={isDialogBusy}
                      onClick={props.onClose}
                    >
                      CANCEL
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : null}
        </DialogPanel>
      </div>
    </Dialog>
  )
}
