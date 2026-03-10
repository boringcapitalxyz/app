import {
  Dialog,
  DialogBackdrop,
  DialogPanel,
  DialogTitle,
} from '@headlessui/react'

import type { InvestmentRow } from '@/shared/domain/types'
import type { RebalancePreviewResult } from '@/server/services/orderLifecycle'
import type { PreparedOrderLifecyclePhase } from '@/client/features/orders/hooks/usePreparedOrderLifecycle'
import type { PresentedAppError } from '@/client/ui/state/errorPresenter'
import { OrderExecutionStatusPanel } from '@/client/features/orders/components/OrderExecutionStatusPanel'
import { QuotePreview } from '@/client/features/orders/components/QuotePreview'
import { AppErrorPanel } from '@/client/ui/components/AppErrorPanel'
import { Identifier } from '@/client/ui/components/Identifier'

export type RebalanceExecutionState = {
  phase: Exclude<PreparedOrderLifecyclePhase, 'IDLE'>
  orderId: string | null
  status: string | null
  updatedAt?: Date | null
  isRefreshing?: boolean
  error?: PresentedAppError | null
  linkedInvestmentId?: string | null
}

function formatPct(weightBps: number): string {
  return `${(weightBps / 100).toFixed(2)}%`
}

function formatUsd(value: number): string {
  return `$${value.toFixed(2)}`
}

export function RebalanceInvestmentDialog(props: {
  investment: InvestmentRow | null
  preview: RebalancePreviewResult | null
  onClose: () => void
  onConfirm?: () => void | Promise<void>
  isLoading?: boolean
  isSubmitting?: boolean
  previewErrorMessage?: string | null
  error?: PresentedAppError | null
  confirmDisabledReason?: string | null
  execution?: RebalanceExecutionState | null
}) {
  const investment = props.investment
  const preview = props.preview
  const execution = props.execution ?? null
  const isExecutionMode = Boolean(execution)
  const isExecutionDismissLocked =
    execution?.phase === 'SUBMITTING' || execution?.phase === 'TRACKING'
  const isDialogBusy = Boolean(props.isSubmitting) || isExecutionDismissLocked

  return (
    <Dialog
      open={Boolean(investment)}
      onClose={() => {
        if (isDialogBusy) return
        props.onClose()
      }}
      className="relative z-[95]"
    >
      <DialogBackdrop className="fixed inset-0 bg-ink/40" />
      <div className="fixed inset-0 flex w-screen items-end justify-center p-3 sm:items-center">
        <DialogPanel className="w-full max-w-3xl border border-ink bg-paper p-3">
          <div className="flex items-start justify-between gap-3">
            <DialogTitle className="text-t12 font-bold">
              REBALANCE POSITION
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
                Rebalance{' '}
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
                  {props.isLoading ? (
                    <div className="t-panel text-t9 text-muted">
                      Building rebalance preview…
                    </div>
                  ) : null}

                  {preview ? (
                    <>
                      {preview.quotePreview ? (
                        <QuotePreview
                          preview={preview.quotePreview}
                          rebalanceContext={{
                            assets: preview.assets,
                            proposedLegs: preview.proposedLegs,
                            skippedLegCount: preview.skippedLegCount,
                            totalPortfolioValueUsd:
                              preview.totalPortfolioValueUsd,
                            totalDriftUsd: preview.totalDriftUsd,
                            totalDriftAddressedUsd:
                              preview.totalDriftAddressedUsd,
                            residualDriftUsd: preview.residualDriftUsd,
                          }}
                        />
                      ) : (
                        <section className="t-panel">
                          <h2 className="t-panel-title">ALLOCATION DRIFT</h2>
                          <div className="mt-2 overflow-x-auto">
                            <table className="w-full border-collapse text-left text-t9">
                              <thead>
                                <tr className="border-b border-ink">
                                  <th className="py-1 pr-2">ASSET</th>
                                  <th className="py-1 pr-2 text-right">
                                    CURRENT
                                  </th>
                                  <th className="py-1 pr-2 text-right">
                                    TARGET
                                  </th>
                                  <th className="py-1 pr-2 text-right">
                                    DRIFT
                                  </th>
                                  <th className="py-1 text-right">VALUE</th>
                                </tr>
                              </thead>
                              <tbody>
                                {preview.assets.map((asset) => (
                                  <tr
                                    key={asset.assetId}
                                    className="border-b border-ink/20 last:border-0"
                                  >
                                    <td className="py-1 pr-2 font-bold">
                                      {asset.symbol}
                                    </td>
                                    <td className="py-1 pr-2 text-right tabular-nums">
                                      {formatPct(asset.currentWeightBps)}
                                    </td>
                                    <td className="py-1 pr-2 text-right tabular-nums">
                                      {formatPct(asset.targetWeightBps)}
                                    </td>
                                    <td className="py-1 pr-2 text-right tabular-nums">
                                      {formatUsd(asset.driftUsd)}
                                    </td>
                                    <td className="py-1 text-right tabular-nums">
                                      {formatUsd(asset.currentValueUsd)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          <div className="mt-2 flex flex-wrap gap-4 text-t9 text-muted">
                            <span>
                              total value:{' '}
                              <span className="font-bold text-ink tabular-nums">
                                {formatUsd(preview.totalPortfolioValueUsd)}
                              </span>
                            </span>
                            <span>
                              drift addressed:{' '}
                              <span className="font-bold text-ink tabular-nums">
                                {formatUsd(preview.totalDriftAddressedUsd)}
                              </span>
                            </span>
                            <span>
                              residual:{' '}
                              <span className="font-bold text-ink tabular-nums">
                                {formatUsd(preview.residualDriftUsd)}
                              </span>
                            </span>
                          </div>
                        </section>
                      )}

                      {preview.message ? (
                        <div className="t-panel text-t9 text-muted">
                          {preview.message}
                        </div>
                      ) : null}

                      <details className="t-panel text-t9">
                        <summary className="cursor-pointer select-none font-bold">
                          skipped legs ({preview.skippedLegCount}) / notes
                        </summary>
                        <div className="mt-2 space-y-2">
                          {preview.skippedLegs.length > 0 ? (
                            preview.skippedLegs.map((leg, idx) => (
                              <div
                                key={`${leg.originAssetId ?? 'na'}:${leg.destinationAssetId ?? 'na'}:${idx}`}
                                className="border border-ink p-2"
                              >
                                <div className="font-bold">
                                  {leg.originSymbol ?? leg.originAssetId ?? '—'}{' '}
                                  →{' '}
                                  {leg.destinationSymbol ??
                                    leg.destinationAssetId ??
                                    '—'}
                                </div>
                                <div className="mt-1 text-muted">
                                  {leg.message}
                                </div>
                              </div>
                            ))
                          ) : (
                            <div className="text-muted">
                              All planned legs are above dust thresholds.
                            </div>
                          )}
                        </div>
                      </details>
                    </>
                  ) : null}

                  {props.previewErrorMessage ? (
                    <div className="t-panel text-t9">
                      <span className="font-bold">ERROR:</span>{' '}
                      {props.previewErrorMessage}
                    </div>
                  ) : null}

                  {props.error ? (
                    <AppErrorPanel
                      error={props.error}
                      className="text-red-700"
                    />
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
                      disabled={
                        Boolean(props.isSubmitting) ||
                        Boolean(props.confirmDisabledReason) ||
                        !preview?.quotePreview
                      }
                      onClick={() => void props.onConfirm?.()}
                    >
                      {props.isSubmitting ? 'Submitting…' : 'Confirm rebalance'}
                    </button>
                    <button
                      type="button"
                      className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={isDialogBusy}
                      onClick={props.onClose}
                    >
                      Cancel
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
