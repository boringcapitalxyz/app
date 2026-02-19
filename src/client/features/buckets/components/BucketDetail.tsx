import { BucketWeightsEditor } from './BucketWeightsEditor'
import { TOTAL_WEIGHT_BPS } from './bucketWeights'
import { useBucketDetail } from './useBucketDetail'
import type { Bucket } from '@/shared/domain/types'

export function BucketDetail({
  bucket,
  onComponentsChange,
  readOnly = false,
}: {
  bucket: Bucket
  onComponentsChange?: (components: Bucket['components'] | null) => void
  readOnly?: boolean
}) {
  const {
    activeBoundaryIdx,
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

  return (
    <section className="t-panel">
      <div className="flex flex-col gap-1">
        <h1 className="text-t12 font-bold">{bucket.name}</h1>
        <p className="text-t10 text-muted">{bucket.description}</p>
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
              : 'Drag dividers or edit % to adjust allocation (always 100%).'
          }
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
    </section>
  )
}
