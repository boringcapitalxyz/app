import { useEffect, useMemo, useRef, useState } from 'react'
import { TOTAL_WEIGHT_BPS, normalizeComponentsToTotal } from './basketWeights'
import { useBasketWeightsInteractions } from './useBasketWeightsInteractions'

import type { Basket } from '@/shared/domain/types'

function sameComponents(
  a: Basket['components'],
  b: Basket['components'],
): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i]?.assetId !== b[i]?.assetId) return false
    if (a[i]?.weightBps !== b[i]?.weightBps) return false
  }
  return true
}

export function useBasketDetail({
  basket,
  onComponentsChange,
}: {
  basket: Basket
  onComponentsChange?: (components: Basket['components'] | null) => void
}) {
  const lastBasketIdRef = useRef<string | null>(null)

  const baseComponents = useMemo(
    () => normalizeComponentsToTotal(basket.components, TOTAL_WEIGHT_BPS),
    [basket.components, basket.id],
  )

  const [isCustomized, setIsCustomized] = useState(false)

  const editor = useBasketWeightsInteractions({
    initialComponents: baseComponents,
    onCommit: (next) => {
      const isBase = sameComponents(next, baseComponents)
      setIsCustomized(!isBase)
      onComponentsChange?.(isBase ? null : next)
    },
  })
  const { replaceComponentsFromExternal } = editor

  useEffect(() => {
    const isNewBasket = lastBasketIdRef.current !== basket.id
    if (isNewBasket) {
      lastBasketIdRef.current = basket.id
      setIsCustomized(false)
      replaceComponentsFromExternal(baseComponents)
      return
    }

    if (!isCustomized) {
      replaceComponentsFromExternal(baseComponents)
    }
  }, [baseComponents, basket.id, isCustomized, replaceComponentsFromExternal])

  function reset() {
    editor.commitComponents(baseComponents)
  }

  return {
    activeBoundaryIdx: editor.activeBoundaryIdx,
    barRef: editor.barRef,
    baseComponents,
    boundaries: editor.boundaries,
    components: editor.components,
    editingAssetId: editor.editingAssetId,
    isCustomized,
    onBoundaryPointerDown: editor.onBoundaryPointerDown,
    onBoundaryPointerMove: editor.onBoundaryPointerMove,
    onBoundaryPointerUpOrCancel: editor.onBoundaryPointerUpOrCancel,
    onWeightBlur: editor.onWeightBlur,
    onWeightChange: editor.onWeightChange,
    onWeightFocus: editor.onWeightFocus,
    reset,
    totalBps: editor.totalBps,
    weightDrafts: editor.weightDrafts,
  }
}
