import { BasketWeightsEditor } from './BasketWeightsEditor'
import { TOTAL_WEIGHT_BPS } from './basketWeights'
import { useBasketDetail } from './useBasketDetail'
import type { Basket } from '@/shared/domain/types'

export function BasketDetail({
  basket,
  onComponentsChange,
}: {
  basket: Basket
  onComponentsChange?: (components: Basket['components'] | null) => void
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
  } = useBasketDetail({ basket, onComponentsChange })

  return (
    <section className="t-panel">
      <div className="flex flex-col gap-1">
        <h1 className="text-t12 font-bold">{basket.name}</h1>
        <p className="text-t10 text-muted">{basket.description}</p>
        <div className="text-t10">
          <span className="font-bold">Risk:</span>{' '}
          <span className="uppercase">{basket.riskTag}</span>
        </div>
      </div>

      <div className="mt-4">
        <BasketWeightsEditor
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
