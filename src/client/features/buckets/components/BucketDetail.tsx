import { BucketWeightsEditor } from './BucketWeightsEditor'
import { TOTAL_WEIGHT_BPS } from './bucketWeights'
import { useBucketDetail } from './useBucketDetail'
import type { Bucket } from '@/shared/domain/types'

export function BucketDetail({
  bucket,
  onComponentsChange,
}: {
  bucket: Bucket
  onComponentsChange?: (components: Bucket['components'] | null) => void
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
          onBoundaryPointerDown={onBoundaryPointerDown}
          onBoundaryPointerMove={onBoundaryPointerMove}
          onBoundaryPointerUpOrCancel={onBoundaryPointerUpOrCancel}
          onReset={reset}
          onWeightBlur={onWeightBlur}
          onWeightChange={onWeightChange}
          onWeightFocus={onWeightFocus}
          totalBps={totalBps}
          weightDrafts={weightDrafts}
        />
      </div>
    </section>
  )
}
