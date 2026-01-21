import { useMemo, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent } from 'react'

import type { BenchmarkPoint } from '@/shared/domain/types'

type Series = {
  id: string
  label: string
  points: Array<BenchmarkPoint>
}

type TooltipRow = {
  label: string
  color: string
  v: number
}

type HoverPoint = {
  color: string
  v: number
}

const COLORS = [
  '#2563eb', // blue
  '#16a34a', // green
  '#f97316', // orange
  '#a855f7', // purple
  '#ef4444', // red
  '#14b8a6', // teal
]

const INK = 'rgb(var(--terminal-ink))'
const MUTED = 'rgb(var(--terminal-muted))'

function fmtPct(x: number): string {
  const pct = (x - 1) * 100
  const sign = pct > 0 ? '+' : ''
  return `${sign}${pct.toFixed(1)}%`
}

function fmtX(x: number): string {
  return `${x.toFixed(2)}x`
}

function normalize(
  points: Array<BenchmarkPoint>,
): Array<{ t: Date; v: number }> {
  const first = points[0]?.valueUsd
  if (!first || first <= 0) return []
  return points.map((p) => ({ t: p.t, v: p.valueUsd / first }))
}

function extent(all: Array<Array<{ v: number }>>): {
  min: number
  max: number
} {
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  for (const series of all) {
    for (const p of series) {
      if (!Number.isFinite(p.v)) continue
      min = Math.min(min, p.v)
      max = Math.max(max, p.v)
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max))
    return { min: 0.9, max: 1.1 }
  if (min === max) return { min: min * 0.99, max: max * 1.01 }
  const pad = (max - min) * 0.08
  return { min: min - pad, max: max + pad }
}

function linePath(args: {
  points: Array<{ v: number }>
  x0: number
  y0: number
  w: number
  h: number
  minY: number
  maxY: number
}): string {
  const n = args.points.length
  if (n === 0) return ''

  const scaleX = (i: number) =>
    args.x0 + (n === 1 ? args.w / 2 : (i / (n - 1)) * args.w)
  const scaleY = (v: number) =>
    args.y0 + args.h - ((v - args.minY) / (args.maxY - args.minY)) * args.h

  let d = ''
  for (let i = 0; i < n; i++) {
    const p = args.points.at(i)
    if (!p) continue
    const x = scaleX(i)
    const y = scaleY(p.v)
    d += i === 0 ? `M ${x} ${y}` : ` L ${x} ${y}`
  }
  return d
}

export function PerformanceChart(props: {
  title?: string
  basketLabel: string
  basketPoints: Array<BenchmarkPoint>
  benchmarkSeries: Array<Series>
}) {
  const svgRef = useRef<SVGSVGElement | null>(null)
  const activePointerIdRef = useRef<number | null>(null)
  const [isScrubbing, setIsScrubbing] = useState(false)
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)
  const [hoverClientX, setHoverClientX] = useState<number | null>(null)

  const basket = useMemo(
    () => normalize(props.basketPoints),
    [props.basketPoints],
  )
  const benchmarks = useMemo(
    () =>
      props.benchmarkSeries.map((s) => ({
        id: s.id,
        label: s.label,
        points: normalize(s.points),
      })),
    [props.benchmarkSeries],
  )

  const allSeries = [basket, ...benchmarks.map((s) => s.points)].filter(
    (s) => s.length,
  )
  const { min, max } = extent(allSeries)

  const W = 1000
  const H = 320
  const padL = 56
  const padR = 18
  const padT = 18
  const padB = 34
  const plotW = W - padL - padR
  const plotH = H - padT - padB

  const yTicks = 4
  const xTicks = 4

  const basketLast = basket[basket.length - 1]?.v
  const title = props.title ?? 'PERFORMANCE (1Y, START = 1.00)'

  const n = basket.length
  const scaleX = (i: number) =>
    padL + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW)
  const scaleY = (v: number) => padT + plotH - ((v - min) / (max - min)) * plotH

  const hoverX = hoverIdx !== null ? scaleX(hoverIdx) : null

  function onPointerMove(e: PointerEvent<SVGSVGElement>) {
    if (!svgRef.current) return
    if (n <= 0) return
    if (activePointerIdRef.current === e.pointerId) {
      e.preventDefault()
      e.stopPropagation()
    }
    const rect = svgRef.current.getBoundingClientRect()
    const xView = ((e.clientX - rect.left) / rect.width) * W
    const clamped = Math.max(padL, Math.min(padL + plotW, xView))
    const idx = n === 1 ? 0 : Math.round(((clamped - padL) / plotW) * (n - 1))
    setHoverIdx(Math.max(0, Math.min(n - 1, idx)))
    setHoverClientX(e.clientX)
  }

  function onPointerLeave() {
    if (activePointerIdRef.current !== null) return
    setHoverIdx(null)
    setHoverClientX(null)
  }

  function onPointerDown(e: PointerEvent<SVGSVGElement>) {
    if (!svgRef.current) return
    if (activePointerIdRef.current !== null) return
    if (e.pointerType === 'mouse' && e.button !== 0) return

    activePointerIdRef.current = e.pointerId
    setIsScrubbing(true)
    svgRef.current.setPointerCapture(e.pointerId)
    onPointerMove(e)

    e.preventDefault()
    e.stopPropagation()
  }

  function onPointerUpOrCancel(e: PointerEvent<SVGSVGElement>) {
    if (!svgRef.current) return
    if (activePointerIdRef.current !== e.pointerId) return

    activePointerIdRef.current = null
    setIsScrubbing(false)

    if (svgRef.current.hasPointerCapture(e.pointerId)) {
      svgRef.current.releasePointerCapture(e.pointerId)
    }

    const rect = svgRef.current.getBoundingClientRect()
    const isInside =
      e.clientX >= rect.left &&
      e.clientX <= rect.right &&
      e.clientY >= rect.top &&
      e.clientY <= rect.bottom
    if (!isInside) onPointerLeave()

    e.preventDefault()
    e.stopPropagation()
  }

  const tooltip = useMemo(() => {
    if (hoverIdx === null) return null
    const basketPoint = basket.at(hoverIdx)
    if (!basketPoint) return null
    const rows = [
      { label: props.basketLabel, color: COLORS[0], v: basketPoint.v },
      ...benchmarks.map((s, idx) => ({
        label: s.label,
        color: COLORS[(idx + 1) % COLORS.length],
        v: s.points.at(hoverIdx)?.v,
      })),
    ].filter(
      (r): r is TooltipRow => typeof r.v === 'number' && Number.isFinite(r.v),
    )

    return {
      t: basketPoint.t,
      rows,
    }
  }, [benchmarks, hoverIdx, basket, props.basketLabel])

  let tooltipStyle: CSSProperties | undefined
  if (tooltip && hoverClientX !== null && svgRef.current) {
    const rect = svgRef.current.getBoundingClientRect()
    const x = hoverClientX - rect.left
    const maxLeft = Math.max(8, rect.width - 220)
    const left = Math.max(8, Math.min(maxLeft, x + 12))
    tooltipStyle = { left }
  }

  return (
    <div
      className="t-panel"
      style={isScrubbing ? { userSelect: 'none' } : undefined}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="t-panel-title">{title}</h2>
        <div className="text-t9 text-muted">
          {basketLast ? `${props.basketLabel}: ${fmtPct(basketLast)}` : null}
        </div>
      </div>

      {allSeries.length === 0 ? (
        <div className="mt-3 text-t10 text-muted">No data</div>
      ) : (
        <div className="relative mt-3">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            className="h-[260px] w-full"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerLeave={onPointerLeave}
            onPointerUp={onPointerUpOrCancel}
            onPointerCancel={onPointerUpOrCancel}
          >
            <rect x="0" y="0" width={W} height={H} fill="transparent" />

            {Array.from({ length: yTicks + 1 }).map((_, i) => {
              const y = padT + (i / yTicks) * plotH
              const v = max - (i / yTicks) * (max - min)
              return (
                <g key={i}>
                  <line
                    x1={padL}
                    x2={padL + plotW}
                    y1={y}
                    y2={y}
                    stroke={INK}
                    strokeOpacity={0.08}
                  />
                  <text
                    x={padL - 10}
                    y={y + 4}
                    textAnchor="end"
                    fontSize="12"
                    fill={MUTED}
                    className="tabular-nums"
                  >
                    {v.toFixed(2)}
                  </text>
                </g>
              )
            })}

            {Array.from({ length: xTicks + 1 }).map((_, i) => {
              const x = padL + (i / xTicks) * plotW
              return (
                <line
                  key={i}
                  x1={x}
                  x2={x}
                  y1={padT}
                  y2={padT + plotH}
                  stroke={INK}
                  strokeOpacity={0.06}
                />
              )
            })}

            <rect
              x={padL}
              y={padT}
              width={plotW}
              height={plotH}
              fill="transparent"
              stroke={INK}
              strokeOpacity={0.18}
            />

            <line
              x1={padL}
              x2={padL}
              y1={padT}
              y2={padT + plotH}
              stroke={INK}
              strokeOpacity={0.55}
              strokeWidth={1.5}
            />

            <path
              d={linePath({
                points: basket,
                x0: padL,
                y0: padT,
                w: plotW,
                h: plotH,
                minY: min,
                maxY: max,
              })}
              fill="none"
              stroke={COLORS[0]}
              strokeWidth={2.5}
            />

            {benchmarks.map((s, idx) => (
              <path
                key={s.id}
                d={linePath({
                  points: s.points,
                  x0: padL,
                  y0: padT,
                  w: plotW,
                  h: plotH,
                  minY: min,
                  maxY: max,
                })}
                fill="none"
                stroke={COLORS[(idx + 1) % COLORS.length]}
                strokeWidth={2}
                opacity={0.95}
              />
            ))}

            {hoverX !== null ? (
              <>
                <line
                  x1={hoverX}
                  x2={hoverX}
                  y1={padT}
                  y2={padT + plotH}
                  stroke={INK}
                  strokeOpacity={0.35}
                  strokeWidth={1}
                  strokeDasharray="4 4"
                />
                {(() => {
                  const hoverIndex = hoverIdx ?? 0
                  const points = [
                    { color: COLORS[0], v: basket.at(hoverIndex)?.v },
                    ...benchmarks.map((s, seriesIdx) => ({
                      color: COLORS[(seriesIdx + 1) % COLORS.length],
                      v: s.points.at(hoverIndex)?.v,
                    })),
                  ].filter(
                    (p): p is HoverPoint =>
                      typeof p.v === 'number' && Number.isFinite(p.v),
                  )

                  return points.map((p, i) => (
                    <circle
                      key={i}
                      cx={hoverX}
                      cy={scaleY(p.v)}
                      r={4}
                      fill="rgb(var(--terminal-paper))"
                      stroke={p.color}
                      strokeWidth={2}
                    />
                  ))
                })()}
              </>
            ) : null}

            <rect
              x={padL}
              y={padT}
              width={plotW}
              height={plotH}
              fill="transparent"
            />
          </svg>

          {tooltip && tooltipStyle ? (
            <div
              className="pointer-events-none absolute top-2"
              style={tooltipStyle}
            >
              <div className="t-panel w-[220px]">
                <div className="text-t9 text-muted">
                  {tooltip.t.toISOString().slice(0, 10)}
                </div>
                <div className="mt-2 space-y-1 text-t10">
                  {tooltip.rows.map((r) => (
                    <div
                      key={r.label}
                      className="flex items-center justify-between gap-3"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="inline-block h-2.5 w-2.5 rounded-sm"
                          style={{ background: r.color }}
                        />
                        <span className="truncate">{r.label}</span>
                      </div>
                      <div className="shrink-0 tabular-nums">
                        {fmtX(r.v)} {fmtPct(r.v)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}

          <div className="mt-3 flex flex-wrap gap-3 text-t9">
            <div className="flex items-center gap-2">
              <span
                className="inline-block h-2.5 w-2.5 rounded-sm"
                style={{ background: COLORS[0] }}
              />
              <span className="font-bold">{props.basketLabel}</span>
            </div>
            {benchmarks.map((s, idx) => {
              const last = s.points[s.points.length - 1]?.v
              return (
                <div key={s.id} className="flex items-center gap-2">
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-sm"
                    style={{ background: COLORS[(idx + 1) % COLORS.length] }}
                  />
                  <span>
                    {s.label}
                    {last ? ` (${fmtPct(last)})` : ''}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
