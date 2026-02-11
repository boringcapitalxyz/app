import { useBasketWeightsInteractions } from './useBasketWeightsInteractions'

import type { Basket } from '@/shared/domain/types'

type BasketComponents = Basket['components']

export function useBasketWeightsEditor({
  initialComponents,
  onComponentsChange,
}: {
  initialComponents: BasketComponents
  onComponentsChange?: (components: BasketComponents) => void
}) {
  const editor = useBasketWeightsInteractions({
    initialComponents,
    onCommit: onComponentsChange,
  })

  function addComponent(component: BasketComponents[number]) {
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
