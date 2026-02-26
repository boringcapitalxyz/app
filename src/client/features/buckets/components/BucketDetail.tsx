import { useState } from 'react'
import {
  Dialog,
  DialogBackdrop,
  DialogPanel,
  DialogTitle,
} from '@headlessui/react'

import { BucketWeightsEditor } from './BucketWeightsEditor'
import { TOTAL_WEIGHT_BPS } from './bucketWeights'
import { useBucketDetail } from './useBucketDetail'
import type { ReactNode } from 'react'
import type { Bucket } from '@/shared/domain/types'

type BucketDetailProps = {
  bucket: Bucket
  onComponentsChange?: (components: Bucket['components'] | null) => void
  readOnly?: boolean
  onBucketMe?: () => void
  bucketMePending?: boolean
  bucketMeDisabled?: boolean
  bucketMeBlockedReason?: string | null
  bucketMeErrorMessage?: string | null
  headerRight?: ReactNode
}

export function BucketDetail({
  bucket,
  onComponentsChange,
  readOnly = false,
  onBucketMe,
  bucketMePending = false,
  bucketMeDisabled = false,
  bucketMeBlockedReason = null,
  bucketMeErrorMessage = null,
  headerRight,
}: BucketDetailProps) {
  const [isBucketMeDialogOpen, setIsBucketMeDialogOpen] = useState(false)
  const {
    activeBoundaryIdx,
    autoAdjustToTotal,
    barRef,
    boundaries,
    components,
    editingAssetId,
    isCustomized,
    onBoundaryPointerDown,
    onBoundaryPointerMove,
    onBoundaryPointerUpOrCancel,
    onWeightBlur,
    onWeightChange,
    onWeightFocus,
    reset,
    totalBps,
    weightDrafts,
  } = useBucketDetail({ bucket, onComponentsChange })
  const showBucketMeAction = !readOnly && Boolean(onBucketMe)
  const hasInvalidTotal = totalBps !== TOTAL_WEIGHT_BPS
  const resolvedBucketMeDisabled = bucketMeDisabled || hasInvalidTotal
  const resolvedBucketMeBlockedReason = hasInvalidTotal
    ? 'Allocation must total 100% before you can continue.'
    : bucketMeBlockedReason

  return (
    <section className="t-panel">
      <div className="flex items-start justify-between gap-2">
        <h1 className="min-w-0 font-slab text-t14 font-medium">
          {bucket.name}
        </h1>
        {headerRight}
      </div>

      <div className="mt-4">
        <BucketWeightsEditor
          activeBoundaryIdx={activeBoundaryIdx}
          barRef={barRef}
          boundaries={boundaries}
          components={components}
          editingAssetId={editingAssetId}
          expectedTotalBps={TOTAL_WEIGHT_BPS}
          isCustomized={isCustomized}
          note={
            readOnly
              ? 'Allocation is locked for this investment.'
              : 'Drag dividers or edit % to adjust allocation. Use AUTO ADJUST to return to 100%.'
          }
          errorMessage={
            readOnly || !hasInvalidTotal ? null : 'Allocation must sum to 100%.'
          }
          onAutoAdjust={readOnly ? undefined : autoAdjustToTotal}
          onBoundaryPointerDown={
            readOnly ? () => undefined : onBoundaryPointerDown
          }
          onBoundaryPointerMove={
            readOnly ? () => undefined : onBoundaryPointerMove
          }
          onBoundaryPointerUpOrCancel={
            readOnly ? () => undefined : onBoundaryPointerUpOrCancel
          }
          onReset={readOnly ? undefined : reset}
          onWeightBlur={readOnly ? () => undefined : onWeightBlur}
          onWeightChange={readOnly ? () => undefined : onWeightChange}
          onWeightFocus={readOnly ? () => undefined : onWeightFocus}
          readOnly={readOnly}
          totalBps={totalBps}
          weightDrafts={weightDrafts}
        />
      </div>

      {showBucketMeAction ? (
        <div className="mt-4">
          <button
            type="button"
            className="t-btn t-btn-primary w-full"
            disabled={resolvedBucketMeDisabled}
            onClick={() => setIsBucketMeDialogOpen(true)}
          >
            {bucketMePending ? 'CREATING…' : 'BUCKET ME'}
          </button>
          {resolvedBucketMeBlockedReason ? (
            <div className="mt-2 text-t9 text-muted">
              {resolvedBucketMeBlockedReason}
            </div>
          ) : null}
          {bucketMeErrorMessage ? (
            <div className="mt-2 text-t9 text-red-700">
              {bucketMeErrorMessage}
            </div>
          ) : null}
        </div>
      ) : null}

      <Dialog
        open={showBucketMeAction && isBucketMeDialogOpen}
        onClose={() => setIsBucketMeDialogOpen(false)}
        className="relative z-[90]"
      >
        <DialogBackdrop className="fixed inset-0 bg-ink/40" />

        <div className="fixed inset-0 flex w-screen items-end justify-center p-3 sm:items-center">
          <DialogPanel className="w-full max-w-lg rounded-sm border border-[#c6d6e8] bg-paper p-3">
            <div className="flex items-start justify-between gap-2">
              <DialogTitle className="text-t12 font-bold">
                BUCKET ME
              </DialogTitle>
              <button
                type="button"
                className="t-btn"
                onClick={() => setIsBucketMeDialogOpen(false)}
              >
                CLOSE
              </button>
            </div>

            <div className="mt-3 space-y-2 text-t10">
              <p>
                This creates a draft investment from your current bucket
                allocation.
              </p>
              <p>
                You will continue on the investment page to set amount and
                execute the order.
              </p>
            </div>

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                className="t-btn"
                onClick={() => setIsBucketMeDialogOpen(false)}
              >
                CANCEL
              </button>
              <button
                type="button"
                className="t-btn t-btn-primary"
                disabled={resolvedBucketMeDisabled}
                onClick={() => {
                  setIsBucketMeDialogOpen(false)
                  onBucketMe?.()
                }}
              >
                CONFIRM BUCKET ME
              </button>
            </div>
          </DialogPanel>
        </div>
      </Dialog>
    </section>
  )
}
