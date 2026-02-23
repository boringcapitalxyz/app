import { useEffect, useMemo, useRef, useState } from 'react'
import { TOTAL_WEIGHT_BPS, normalizeComponentsToTotal } from './bucketWeights'
import { useBucketWeightsInteractions } from './useBucketWeightsInteractions'

import type { Bucket } from '@/shared/domain/types'

function sameComponents(
  a: Bucket['components'],
  b: Bucket['components'],
): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i]?.assetId !== b[i]?.assetId) return false
    if (a[i]?.weightBps !== b[i]?.weightBps) return false
  }
  return true
}

export function useBucketDetail({
  bucket,
  onComponentsChange,
}: {
  bucket: Bucket
  onComponentsChange?: (components: Bucket['components'] | null) => void
}) {
  const lastBucketIdRef = useRef<string | null>(null)

  const baseComponents = useMemo(
    () => normalizeComponentsToTotal(bucket.components, TOTAL_WEIGHT_BPS),
    [bucket.components, bucket.id],
  )

  const [isCustomized, setIsCustomized] = useState(false)

  const editor = useBucketWeightsInteractions({
    initialComponents: baseComponents,
    onCommit: (next) => {
      const isBase = sameComponents(next, baseComponents)
      setIsCustomized(!isBase)
      onComponentsChange?.(isBase ? null : next)
    },
  })
  const { replaceComponentsFromExternal } = editor

  useEffect(() => {
    const isNewBucket = lastBucketIdRef.current !== bucket.id
    if (isNewBucket) {
      lastBucketIdRef.current = bucket.id
      setIsCustomized(false)
      replaceComponentsFromExternal(baseComponents)
      return
    }

    if (!isCustomized) {
      replaceComponentsFromExternal(baseComponents)
    }
  }, [baseComponents, bucket.id, isCustomized, replaceComponentsFromExternal])

  function reset() {
    editor.commitComponents(baseComponents)
  }

  return {
    activeBoundaryIdx: editor.activeBoundaryIdx,
    autoAdjustToTotal: editor.autoAdjustToTotal,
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
