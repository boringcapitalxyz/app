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

  // Ensure every component has at least MIN_COMPONENT_BPS when feasible.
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
    // Remove extra bps from largest buckets first.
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

export function BasketDetail({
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

  const [components, setComponents] = useState(() =>
    normalizeComponentsToTotal(basket.components, TOTAL_WEIGHT_BPS),
  )
  const [isCustomized, setIsCustomized] = useState(false)
  const [activeBoundaryIdx, setActiveBoundaryIdx] = useState<number | null>(
    null,
  )
  const [editingAssetId, setEditingAssetId] = useState<string | null>(null)
  const [weightDrafts, setWeightDrafts] = useState<Record<string, string>>({})

  const baseComponents = useMemo(
    () => normalizeComponentsToTotal(basket.components, TOTAL_WEIGHT_BPS),
    [basket.components, basket.id],
  )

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

  const boundaries = useMemo(() => {
    let cum = 0
    return components.slice(0, -1).map((c, idx) => {
      cum += c.weightBps
      return { boundaryIdx: idx, leftPct: (cum / TOTAL_WEIGHT_BPS) * 100 }
    })
  }, [components])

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
        <div className="flex items-center justify-between gap-3">
          <div className="text-t10 font-bold">Constituents</div>
          <div className="flex items-center gap-2">
            <div
              className={[
                'text-t9 tabular-nums',
                totalBps === TOTAL_WEIGHT_BPS ? 'text-muted' : 'text-red-700',
              ].join(' ')}
            >
              Total: {(totalBps / 100).toFixed(2)}%
            </div>
            {isCustomized ? (
              <button
                type="button"
                className="t-btn px-1 py-0.5 text-t9"
                onClick={() => {
                  commitComponents(baseComponents)
                }}
              >
                Reset
              </button>
            ) : null}
          </div>
        </div>

        <div className="mt-2">
          <div
            ref={barRef}
            className="relative h-6 w-full select-none overflow-hidden border border-ink bg-paper"
          >
            <div className="flex h-full">
              {components.map((c, idx) => (
                <div
                  key={c.assetId}
                  className={[
                    'h-full',
                    idx === components.length - 1 ? '' : 'border-r border-ink',
                    [
                      'bg-ink/10',
                      'bg-ink/20',
                      'bg-ink/30',
                      'bg-ink/40',
                      'bg-ink/50',
                    ][idx % 5],
                  ].join(' ')}
                  style={{ flex: c.weightBps }}
                  title={`${c.token?.symbol ?? c.assetId}: ${(c.weightBps / 100).toFixed(2)}%`}
                />
              ))}
            </div>

            {boundaries.map(({ boundaryIdx, leftPct }) => (
              <div
                key={boundaryIdx}
                className={[
                  'absolute top-0 h-full w-4 -translate-x-1/2 touch-none',
                  'cursor-col-resize',
                ].join(' ')}
                style={{ left: `${leftPct}%` }}
                role="separator"
                aria-orientation="vertical"
                aria-label={`Resize between ${components[boundaryIdx].token?.symbol ?? components[boundaryIdx].assetId} and ${
                  components[boundaryIdx + 1].token?.symbol ??
                  components[boundaryIdx + 1].assetId
                }`}
                onPointerDown={(e) => onBoundaryPointerDown(boundaryIdx, e)}
                onPointerMove={onBoundaryPointerMove}
                onPointerUp={onBoundaryPointerUpOrCancel}
                onPointerCancel={onBoundaryPointerUpOrCancel}
              >
                <div
                  className={[
                    'mx-auto h-full w-px bg-ink',
                    activeBoundaryIdx === boundaryIdx ? 'w-0.5' : '',
                  ].join(' ')}
                />
              </div>
            ))}
          </div>
          <div className="mt-1 text-t9 text-muted">
            Drag dividers or edit % to adjust allocation (always 100%).
          </div>
        </div>

        <ul className="mt-2 space-y-1 text-t10">
          {components.map((c, idx) => (
            <li key={c.assetId} className="flex items-center justify-between">
              <span className="flex items-center gap-2 truncate">
                {c.token?.icon ? (
                  <img
                    src={c.token.icon}
                    alt=""
                    className="h-4 w-4 rounded-full"
                  />
                ) : null}
                <span className="truncate">{c.token?.symbol ?? c.assetId}</span>
              </span>
              <span className="ml-4 flex items-center gap-1 tabular-nums">
                <input
                  className="t-input w-20 px-1 py-0.5 text-right text-t10"
                  aria-label={`Allocation for ${c.token?.symbol ?? c.assetId}`}
                  inputMode="decimal"
                  value={
                    editingAssetId === c.assetId
                      ? (weightDrafts[c.assetId] ?? '')
                      : (c.weightBps / 100).toFixed(2)
                  }
                  onFocus={() => {
                    setEditingAssetId(c.assetId)
                    setWeightDrafts((prev) => ({
                      ...prev,
                      [c.assetId]: (c.weightBps / 100).toFixed(2),
                    }))
                  }}
                  onChange={(e) => {
                    const raw = e.target.value
                    setWeightDrafts((prev) => ({ ...prev, [c.assetId]: raw }))

                    const trimmed = raw.trim()
                    if (trimmed.length === 0) return

                    const pct = Number(trimmed)
                    if (!Number.isFinite(pct)) return

                    setComponentWeightBps(idx, Math.round(pct * 100))
                  }}
                  onBlur={() => {
                    setEditingAssetId((prev) =>
                      prev === c.assetId ? null : prev,
                    )
                    setWeightDrafts((prev) => {
                      if (!(c.assetId in prev)) return prev
                      const next = { ...prev }
                      delete next[c.assetId]
                      return next
                    })
                  }}
                />
                <span>%</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
