import { useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import type { Basket } from '@/shared/domain/types'

const TOTAL_WEIGHT_BPS = 10_000
const MIN_COMPONENT_BPS = 1

function normalizeComponentsToTotal(
  components: Basket['components'],
  totalBps: number,
): Basket['components'] {
  if (components.length === 0) return components

  const sum = components.reduce((acc, c) => acc + c.weightBps, 0)
  if (sum === totalBps) return components
  if (sum <= 0) {
    const per = Math.floor(totalBps / components.length)
    const rem = totalBps - per * components.length
    return components.map((c, idx) => ({
      ...c,
      weightBps: per + (idx < rem ? 1 : 0),
    }))
  }

  const exact = components.map((c) => (c.weightBps / sum) * totalBps)
  const floored = exact.map((x) => Math.floor(x))

  let flooredSum = floored.reduce((acc, x) => acc + x, 0)
  let remainder = totalBps - flooredSum

  for (let i = 0; i < floored.length; i++) {
    if (floored[i] >= MIN_COMPONENT_BPS) continue
    const needed = MIN_COMPONENT_BPS - floored[i]
    floored[i] = MIN_COMPONENT_BPS
    remainder -= needed
  }

  if (remainder > 0) {
    const order = exact
      .map((x, idx) => ({ idx, frac: x - Math.floor(x) }))
      .sort((a, b) => b.frac - a.frac)
    for (let i = 0; i < remainder; i++) {
      floored[order[i % order.length].idx] += 1
    }
  } else if (remainder < 0) {
    const order = floored
      .map((x, idx) => ({ idx, x }))
      .sort((a, b) => b.x - a.x)
    for (let i = 0; i < Math.abs(remainder); i++) {
      const j = order[i % order.length].idx
      if (floored[j] > MIN_COMPONENT_BPS) floored[j] -= 1
    }
  }

  flooredSum = floored.reduce((acc, x) => acc + x, 0)
  if (flooredSum !== totalBps) {
    const delta = totalBps - flooredSum
    const last = floored.length - 1
    floored[last] = Math.max(MIN_COMPONENT_BPS, floored[last] + delta)
  }

  return components.map((c, idx) => ({ ...c, weightBps: floored[idx] }))
}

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
  const barRef = useRef<HTMLDivElement | null>(null)
  const lastBasketIdRef = useRef<string | null>(null)
  const dragRef = useRef<{
    pointerId: number
    boundaryIdx: number
    startClientX: number
    barWidth: number
    startComponents: Basket['components']
    startLeftBps: number
    startRightBps: number
    lastDeltaBps: number
  } | null>(null)

  const baseComponents = useMemo(
    () => normalizeComponentsToTotal(basket.components, TOTAL_WEIGHT_BPS),
    [basket.components, basket.id],
  )

  const [components, setComponents] = useState(() => baseComponents)
  const [isCustomized, setIsCustomized] = useState(false)
  const [activeBoundaryIdx, setActiveBoundaryIdx] = useState<number | null>(
    null,
  )
  const [editingAssetId, setEditingAssetId] = useState<string | null>(null)
  const [weightDrafts, setWeightDrafts] = useState<Record<string, string>>({})

  useEffect(() => {
    const isNewBasket = lastBasketIdRef.current !== basket.id
    if (isNewBasket) {
      lastBasketIdRef.current = basket.id
      setIsCustomized(false)
      setComponents(baseComponents)
      setEditingAssetId(null)
      setWeightDrafts({})
      return
    }

    if (!isCustomized) {
      setComponents(baseComponents)
      setEditingAssetId(null)
      setWeightDrafts({})
    }
  }, [baseComponents, basket.id, isCustomized])

  const totalBps = useMemo(
    () => components.reduce((acc, c) => acc + c.weightBps, 0),
    [components],
  )

  const boundaries = useMemo(() => {
    let cum = 0
    return components.slice(0, -1).map((c, idx) => {
      cum += c.weightBps
      return { boundaryIdx: idx, leftPct: (cum / TOTAL_WEIGHT_BPS) * 100 }
    })
  }, [components])

  function commitComponents(next: Basket['components']) {
    const isBase = sameComponents(next, baseComponents)
    setComponents(next)
    setIsCustomized(!isBase)
    onComponentsChange?.(isBase ? null : next)
  }

  function setComponentWeightBps(componentIdx: number, desiredBps: number) {
    if (componentIdx < 0 || componentIdx >= components.length) return
    if (components.length === 1) {
      commitComponents([{ ...components[0], weightBps: TOTAL_WEIGHT_BPS }])
      return
    }

    const maxBps =
      TOTAL_WEIGHT_BPS - MIN_COMPONENT_BPS * (components.length - 1)
    const nextBps = Math.max(MIN_COMPONENT_BPS, Math.min(maxBps, desiredBps))
    const remaining = TOTAL_WEIGHT_BPS - nextBps

    const others = components.filter((_, idx) => idx !== componentIdx)
    const normalizedOthers = normalizeComponentsToTotal(others, remaining)

    const next = components.map((c, idx) => {
      if (idx === componentIdx) return { ...c, weightBps: nextBps }
      const otherIdx = idx < componentIdx ? idx : idx - 1
      return normalizedOthers[otherIdx]
    })

    commitComponents(next)
  }

  function applyDrag(clientX: number) {
    const drag = dragRef.current
    if (!drag) return

    const rawDeltaBps = Math.round(
      ((clientX - drag.startClientX) / drag.barWidth) * TOTAL_WEIGHT_BPS,
    )
    const minDelta = MIN_COMPONENT_BPS - drag.startLeftBps
    const maxDelta = drag.startRightBps - MIN_COMPONENT_BPS
    const deltaBps = Math.max(minDelta, Math.min(maxDelta, rawDeltaBps))
    if (deltaBps === drag.lastDeltaBps) return
    drag.lastDeltaBps = deltaBps

    const next = drag.startComponents.slice()
    next[drag.boundaryIdx] = {
      ...next[drag.boundaryIdx],
      weightBps: drag.startLeftBps + deltaBps,
    }
    next[drag.boundaryIdx + 1] = {
      ...next[drag.boundaryIdx + 1],
      weightBps: drag.startRightBps - deltaBps,
    }

    commitComponents(next)
  }

  function onBoundaryPointerDown(
    boundaryIdx: number,
    e: PointerEvent<HTMLDivElement>,
  ) {
    if (dragRef.current) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (!barRef.current) return
    if (boundaryIdx < 0 || boundaryIdx >= components.length - 1) return

    const left = components[boundaryIdx]
    const right = components[boundaryIdx + 1]

    const rect = barRef.current.getBoundingClientRect()
    const barWidth = Math.max(1, rect.width)

    dragRef.current = {
      pointerId: e.pointerId,
      boundaryIdx,
      startClientX: e.clientX,
      barWidth,
      startComponents: components,
      startLeftBps: left.weightBps,
      startRightBps: right.weightBps,
      lastDeltaBps: 0,
    }
    setActiveBoundaryIdx(boundaryIdx)
    e.currentTarget.setPointerCapture(e.pointerId)

    e.preventDefault()
    e.stopPropagation()
  }

  function onBoundaryPointerMove(e: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag) return
    if (drag.pointerId !== e.pointerId) return

    applyDrag(e.clientX)

    e.preventDefault()
    e.stopPropagation()
  }

  function onBoundaryPointerUpOrCancel(e: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag) return
    if (drag.pointerId !== e.pointerId) return

    applyDrag(e.clientX)

    dragRef.current = null
    setActiveBoundaryIdx(null)

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }

    e.preventDefault()
    e.stopPropagation()
  }

  function onWeightFocus(assetId: string, weightBps: number) {
    setEditingAssetId(assetId)
    setWeightDrafts((prev) => ({
      ...prev,
      [assetId]: (weightBps / 100).toFixed(2),
    }))
  }

  function onWeightChange(assetId: string, componentIdx: number, raw: string) {
    setWeightDrafts((prev) => ({ ...prev, [assetId]: raw }))

    const trimmed = raw.trim()
    if (trimmed.length === 0) return

    const pct = Number(trimmed)
    if (!Number.isFinite(pct)) return

    setComponentWeightBps(componentIdx, Math.round(pct * 100))
  }

  function onWeightBlur(assetId: string) {
    setEditingAssetId((prev) => (prev === assetId ? null : prev))
    setWeightDrafts((prev) => {
      if (!(assetId in prev)) return prev
      const next = { ...prev }
      delete next[assetId]
      return next
    })
  }

  function reset() {
    commitComponents(baseComponents)
  }

  return {
    activeBoundaryIdx,
    barRef,
    baseComponents,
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
  }
}
