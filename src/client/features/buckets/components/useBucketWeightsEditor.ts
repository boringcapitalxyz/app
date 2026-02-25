import { useBucketWeightsInteractions } from './useBucketWeightsInteractions'

import type { Bucket } from '@/shared/domain/types'

type BucketComponents = Bucket['components']

export function useBucketWeightsEditor({
  initialComponents,
  onComponentsChange,
}: {
  initialComponents: BucketComponents
  onComponentsChange?: (components: BucketComponents) => void
}) {
  const editor = useBucketWeightsInteractions({
    initialComponents,
    onCommit: onComponentsChange,
  })

  function addComponent(component: BucketComponents[number]) {
    editor.replaceComponents([...editor.components, component])
  }

  function removeComponent(assetId: string) {
    editor.replaceComponents(
      editor.components.filter((c) => c.assetId !== assetId),
    )
  }

  return {
    activeBoundaryIdx: editor.activeBoundaryIdx,
    addComponent,
    autoAdjustToTotal: editor.autoAdjustToTotal,
    barRef: editor.barRef,
    boundaries: editor.boundaries,
    components: editor.components,
    editingAssetId: editor.editingAssetId,
    onBoundaryPointerDown: editor.onBoundaryPointerDown,
    onBoundaryPointerMove: editor.onBoundaryPointerMove,
    onBoundaryPointerUpOrCancel: editor.onBoundaryPointerUpOrCancel,
    onWeightBlur: editor.onWeightBlur,
    onWeightChange: editor.onWeightChange,
    onWeightFocus: editor.onWeightFocus,
    removeComponent,
    replaceComponents: editor.replaceComponents,
    totalBps: editor.totalBps,
    weightDrafts: editor.weightDrafts,
  }
}
