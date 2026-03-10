import {
  Dialog,
  DialogBackdrop,
  DialogPanel,
  DialogTitle,
} from '@headlessui/react'

import type { BucketOrderConfirmArgs } from '@/client/features/orders'
import type { PreparedOrderLifecyclePhase } from '@/client/features/orders/hooks/usePreparedOrderLifecycle'
import type { PresentedAppError } from '@/client/ui/state/errorPresenter'
import { OrderExecutionStatusPanel } from '@/client/features/orders/components/OrderExecutionStatusPanel'
import { QuotePreview } from '@/client/features/orders/components/QuotePreview'
import { AppErrorPanel } from '@/client/ui/components/AppErrorPanel'

export type InvestConfirmExecutionState = {
  phase: Exclude<PreparedOrderLifecyclePhase, 'IDLE'>
  orderId: string | null
  status: string | null
  updatedAt?: Date | null
  isRefreshing?: boolean
  error?: PresentedAppError | null
}

export type InvestConfirmDialogProps = {
  confirmState: BucketOrderConfirmArgs | null
  onClose: () => void
  onConfirm: () => void
  isSubmitting?: boolean
  confirmBlockedReason?: string | null
  error?: PresentedAppError | null
  execution?: InvestConfirmExecutionState | null
  linkedInvestmentId: string
}

export function InvestConfirmDialog(props: InvestConfirmDialogProps) {
  const confirmState = props.confirmState
  const execution = props.execution ?? null
  const isExecutionMode = Boolean(execution)
  const isExecutionDismissLocked =
    execution?.phase === 'SUBMITTING' || execution?.phase === 'TRACKING'
  const isDialogBusy = Boolean(props.isSubmitting) || isExecutionDismissLocked

  return (
    <Dialog
      open={Boolean(confirmState)}
      onClose={() => {
        if (isDialogBusy) return
        props.onClose()
      }}
      className="relative z-[95]"
    >
      <DialogBackdrop className="fixed inset-0 bg-ink/40" />
      <div className="fixed inset-0 flex w-screen items-end justify-center p-3 sm:items-center">
        <DialogPanel className="w-full max-w-2xl border border-ink bg-paper p-3">
          <div className="flex items-start justify-between gap-3">
            <DialogTitle className="text-t12 font-bold">
              CONFIRM ORDER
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

          {confirmState ? (
            <div className="mt-4 space-y-4">
              {isExecutionMode && execution ? (
                <>
                  <OrderExecutionStatusPanel
                    phase={execution.phase}
                    status={execution.status}
                    orderId={execution.orderId}
                    linkedInvestmentId={props.linkedInvestmentId}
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
                  <QuotePreview preview={confirmState.preview} />

                  <button
                    type="button"
                    className="t-btn t-btn-primary w-full disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={
                      Boolean(props.isSubmitting) ||
                      Boolean(props.confirmBlockedReason)
                    }
                    onClick={props.onConfirm}
                  >
                    {props.isSubmitting ? 'Confirming…' : 'Confirm'}
                  </button>

                  {props.confirmBlockedReason ? (
                    <div className="t-panel text-muted">
                      {props.confirmBlockedReason}
                    </div>
                  ) : null}

                  {props.error ? (
                    <AppErrorPanel
                      error={props.error}
                      className="text-red-700"
                    />
                  ) : null}
                </>
              )}
            </div>
          ) : null}
        </DialogPanel>
      </div>
    </Dialog>
  )
}
