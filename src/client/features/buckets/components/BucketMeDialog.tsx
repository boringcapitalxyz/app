import {
  Dialog,
  DialogBackdrop,
  DialogPanel,
  DialogTitle,
} from '@headlessui/react'

type BucketMeDialogProps = {
  open: boolean
  confirmDisabled?: boolean
  onClose: () => void
  onConfirm: () => void
}

export function BucketMeDialog({
  open,
  confirmDisabled = false,
  onClose,
  onConfirm,
}: BucketMeDialogProps) {
  return (
    <Dialog open={open} onClose={onClose} className="relative z-[90]">
      <DialogBackdrop className="fixed inset-0 bg-ink/40" />

      <div className="fixed inset-0 flex w-screen items-end justify-center p-3 sm:items-center">
        <DialogPanel className="w-full max-w-lg rounded-sm border border-[#c6d6e8] bg-paper p-3">
          <DialogTitle className="text-t12 font-bold">BUCKET ME</DialogTitle>

          <div className="mt-3 space-y-2 text-t10">
            <p>This creates a new bucket with no funds.</p>
            <p>
              You can then track its performance or choose to deploy funds into
              it.
            </p>
          </div>

          <div className="mt-4 flex items-center justify-end gap-2">
            <button type="button" className="t-btn" onClick={onClose}>
              CANCEL
            </button>
            <button
              type="button"
              className="t-btn t-btn-primary"
              disabled={confirmDisabled}
              onClick={onConfirm}
            >
              CONFIRM BUCKET ME
            </button>
          </div>
        </DialogPanel>
      </div>
    </Dialog>
  )
}
