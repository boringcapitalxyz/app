import { useEffect, useMemo, useRef, useState } from 'react'

import { extent as d3Extent } from 'd3-array'
import { scaleLinear, scaleUtc } from 'd3-scale'
import { line as d3Line } from 'd3-shape'

import type { CSSProperties, PointerEvent } from 'react'
import type { BenchmarkPoint } from '@/shared/domain/types'

type Series = {
  id: string
  label: string
  points: Array<BenchmarkPoint>
}

type RangeKey = '24h' | '1d' | '7d' | '3m' | '1y'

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

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

function fmtUtcYMD(d: Date): string {
  return d.toISOString().slice(0, 10)
}

function fmtUtcMD(d: Date): string {
  return d.toISOString().slice(5, 10)
}

function fmtUtcHM(d: Date): string {
  return d.toISOString().slice(11, 16)
}

function ceilToUtcHour(ms: number): number {
  const d = new Date(ms)
  d.setUTCMinutes(0, 0, 0)
  let t = d.getTime()
  if (t < ms) t += HOUR_MS
  return t
}

function utcHourlyTicks(startMs: number, endMs: number): Array<Date> {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return []
  if (endMs <= startMs) return []
  const out: Array<Date> = []
  for (let t = ceilToUtcHour(startMs); t <= endMs; t += HOUR_MS) {
    out.push(new Date(t))
  }
  return out
}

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
  return points.map((p) => ({
    t: new Date(`${dayKey(p.t)}T00:00:00Z`),
    v: p.valueUsd / first,
  }))
}

function dayKey(d: Date): string {
  return d.toISOString().slice(0, 10)
}

function rangeLabel(range: RangeKey): string {
  switch (range) {
    case '24h':
      return '24H'
    case '1d':
      return '1D'
    case '7d':
      return '7D'
    case '3m':
      return '3M'
    case '1y':
      return '1Y'
  }
}

function rangeLookbackDays(range: RangeKey): number {
  switch (range) {
    case '24h':
    case '1d':
      return 1
    case '7d':
      return 7
    case '3m':
      return 90
    case '1y':
      return 365
  }
}

function rangeStartDayKey(range: RangeKey, endKey: string): string {
  const end = new Date(`${endKey}T00:00:00Z`)
  const start = new Date(end.getTime() - rangeLookbackDays(range) * DAY_MS)
  return dayKey(start)
}

function sliceSeriesToRange(
  points: Array<BenchmarkPoint>,
  startDay: string,
): Array<BenchmarkPoint> {
  if (points.length === 0) return []

  const filtered = points.filter((p) => dayKey(p.t) >= startDay)

  if (filtered.length >= 2 || points.length < 2) return filtered

  // Keep at least two points so the line renders for short ranges.
  return points.slice(-2)
}

function nearestIndexByTime(
  points: Array<{ t: Date }>,
  targetMs: number,
): number {
  if (points.length <= 1) return 0

  let lo = 0
  let hi = points.length - 1

  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (points[mid].t.getTime() < targetMs) lo = mid + 1
    else hi = mid
  }

  if (lo <= 0) return 0
  const after = points[lo]
  const before = points[lo - 1]
  const dBefore = Math.abs(before.t.getTime() - targetMs)
  const dAfter = Math.abs(after.t.getTime() - targetMs)
  return dBefore <= dAfter ? lo - 1 : lo
}

function paddedExtent(all: Array<Array<{ v: number }>>): {
  min: number
  max: number
} {
  const values: Array<number> = []
  for (const series of all) {
    for (const p of series) {
      if (!Number.isFinite(p.v)) continue
      values.push(p.v)
    }
  }

  if (values.length === 0) return { min: 0.9, max: 1.1 }

  const [rawMin, rawMax] = d3Extent(values) as [number, number]
  if (rawMin === rawMax) return { min: rawMin * 0.99, max: rawMax * 1.01 }

  // Find max absolute deviation from 1, then create symmetric range
  const maxDev = Math.max(Math.abs(rawMax - 1), Math.abs(rawMin - 1))
  const pad = maxDev * 0.08
  return { min: 1 - maxDev - pad, max: 1 + maxDev + pad }
}

function computeYTicks(min: number, max: number, count: number): Array<number> {
  // With 1 centered, generate symmetric ticks
  // count should be even to have 1 exactly in the middle
  const step = (max - min) / count
  const ticks: Array<number> = []
  for (let i = 0; i <= count; i++) {
    ticks.push(max - i * step)
  }
  return ticks
}

export function PerformanceChart(props: {
  title?: string
  basketLabel: string
  basketPoints: Array<BenchmarkPoint>
  benchmarkSeries: Array<Series>
}) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const svgRef = useRef<SVGSVGElement | null>(null)
  const activePointerIdRef = useRef<number | null>(null)
  const [containerWidth, setContainerWidth] = useState<number | null>(null)
  const [isScrubbing, setIsScrubbing] = useState(false)
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)
  const [hoverClientX, setHoverClientX] = useState<number | null>(null)
  const [range, setRange] = useState<RangeKey>('1y')

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const setWidth = (width: number) => {
      const next = Math.max(1, Math.round(width))
      setContainerWidth((prev) => (prev === next ? prev : next))
    }

    setWidth(el.getBoundingClientRect().width)

    if (typeof ResizeObserver === 'undefined') return

    const ro = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width
      if (!width) return
      setWidth(width)
    })

    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const endDay = useMemo(() => {
    const basketLast = props.basketPoints.at(-1)?.t
    if (basketLast && Number.isFinite(basketLast.getTime())) {
      return dayKey(basketLast)
    }

    const benchmarkDayKeys = props.benchmarkSeries
      .map((s) => s.points.at(-1)?.t)
      .filter(
        (d): d is Date => d instanceof Date && Number.isFinite(d.getTime()),
      )
      .map((d) => dayKey(d))
    if (benchmarkDayKeys.length === 0) return dayKey(new Date())
    return benchmarkDayKeys.reduce((a, b) => (a > b ? a : b))
  }, [props.basketPoints, props.benchmarkSeries])

  const startDay = useMemo(
    () => rangeStartDayKey(range, endDay),
    [endDay, range],
  )

  const basket = useMemo(
    () => normalize(sliceSeriesToRange(props.basketPoints, startDay)),
    [props.basketPoints, startDay],
  )
  const benchmarks = useMemo(
    () =>
      props.benchmarkSeries.map((s) => ({
        id: s.id,
        label: s.label,
        points: normalize(sliceSeriesToRange(s.points, startDay)),
      })),
    [props.benchmarkSeries, startDay],
  )

  const allSeries = [basket, ...benchmarks.map((s) => s.points)].filter(
    (s) => s.length,
  )
  const { min, max } = paddedExtent(allSeries)

  const W = containerWidth ?? 1000
  const H = 260
  const padL = 12
  const padR = 12
  const padT = 18
  const padB = 34
  const plotW = W - padL - padR
  const plotH = H - padT - padB

  const yTicks = 4

  const basketLast = basket[basket.length - 1]?.v
  const title =
    props.title ?? `PERFORMANCE (${rangeLabel(range)}, START = 1.00)`

  const n = basket.length

  const { xDomainStart, xDomainEnd } = (() => {
    const primary =
      basket.length > 0
        ? basket
        : (benchmarks.find((s) => s.points.length > 0)?.points ?? null)

    if (primary?.length) {
      const start = primary[0].t
      const end = primary[primary.length - 1].t
      if (start.getTime() === end.getTime()) {
        return {
          xDomainStart: new Date(end.getTime() - DAY_MS),
          xDomainEnd: end,
        }
      }
      return { xDomainStart: start, xDomainEnd: end }
    }

    const end = new Date(`${endDay}T00:00:00Z`)
    const start = new Date(`${startDay}T00:00:00Z`)
    const fixedEnd =
      start.getTime() === end.getTime() ? new Date(end.getTime() + DAY_MS) : end
    return { xDomainStart: start, xDomainEnd: fixedEnd }
  })()

  const xScale = scaleUtc()
    .domain([xDomainStart, xDomainEnd])
    .range([padL, padL + plotW])
    .clamp(true)

  const xDomainStartMs = xDomainStart.getTime()
  const xDomainEndMs = xDomainEnd.getTime()

  const yScale = scaleLinear()
    .domain([min, max])
    .range([padT + plotH, padT])

  const line = d3Line<{ t: Date; v: number }>()
    .x((d) => xScale(d.t))
    .y((d) => yScale(d.v))

  const hoverPoint = hoverIdx !== null ? basket.at(hoverIdx) : null
  const hoverX = hoverPoint ? xScale(hoverPoint.t) : null

  const xTickDates = (() => {
    const maxTicks = Math.max(2, Math.floor(plotW / 120))
    const ticks =
      range === '24h'
        ? utcHourlyTicks(xDomainStartMs, xDomainEndMs)
        : xScale.ticks(
            Math.min(
              range === '1y' ? 6 : range === '3m' ? 6 : range === '7d' ? 7 : 2,
              maxTicks,
            ),
          )
    const uniq = new Map<number, Date>()
    for (const d of [xDomainStart, ...ticks, xDomainEnd]) {
      uniq.set(d.getTime(), d)
    }
    return Array.from(uniq.values()).sort((a, b) => a.getTime() - b.getTime())
  })()

  const xTickFormatter = useMemo(() => {
    switch (range) {
      case '24h':
      case '1d':
        return fmtUtcHM
      case '7d':
      case '3m':
        return fmtUtcMD
      case '1y':
        return (d: Date) => d.toISOString().slice(0, 7)
    }
  }, [range])

  const xTickLabelEveryHours = useMemo(() => {
    if (range !== '24h') return null
    const hours = Math.max(
      1,
      Math.round((xDomainEndMs - xDomainStartMs) / HOUR_MS),
    )
    const maxLabels = Math.max(2, Math.floor(plotW / 72))
    for (const step of [1, 2, 3, 4, 6, 8, 12, 24]) {
      if (Math.ceil(hours / step) <= maxLabels) return step
    }
    return 24
  }, [plotW, range, xDomainEndMs, xDomainStartMs])

  useEffect(() => {
    if (hoverIdx !== null && hoverIdx >= basket.length) {
      setHoverIdx(null)
      setHoverClientX(null)
    }
  }, [basket.length, hoverIdx])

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
    const tMs = xScale.invert(clamped).getTime()
    setHoverIdx(n === 1 ? 0 : nearestIndexByTime(basket, tMs))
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
  let tooltipPanelStyle: CSSProperties | undefined
  if (tooltip && hoverClientX !== null && svgRef.current) {
    const rect = svgRef.current.getBoundingClientRect()
    const x = hoverClientX - rect.left
    const panelW = Math.max(0, Math.min(220, rect.width - 16))
    const maxLeft = Math.max(8, rect.width - panelW - 8)
    const left = Math.max(8, Math.min(maxLeft, x + 12))
    tooltipStyle = { left }
    tooltipPanelStyle = panelW > 0 ? { width: panelW } : undefined
  }

  return (
    <div
      className="t-panel"
      style={isScrubbing ? { userSelect: 'none' } : undefined}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-3">
          <h2 className="t-panel-title">{title}</h2>
          <div className="flex flex-wrap gap-1">
            {(
              [
                { key: '24h', label: '24H' },
                { key: '1d', label: '1D' },
                { key: '7d', label: '7D' },
                { key: '3m', label: '3M' },
                { key: '1y', label: '1Y' },
              ] satisfies Array<{ key: RangeKey; label: string }>
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                aria-pressed={range === opt.key}
                onClick={() => setRange(opt.key)}
                className={[
                  't-btn px-1 py-0.5 text-t9',
                  range === opt.key ? 't-btn-primary' : '',
                ].join(' ')}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <div className="text-t9 text-muted">
          {basketLast ? `${props.basketLabel}: ${fmtPct(basketLast)}` : null}
        </div>
      </div>

      <div ref={containerRef} className="relative mt-3 select-none">
        {allSeries.length === 0 ? (
          <div className="text-t10 text-muted">No data</div>
        ) : (
          <>
            <svg
              ref={svgRef}
              viewBox={`0 0 ${W} ${H}`}
              className="h-[260px] w-full select-none"
              style={{ touchAction: 'none' }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerLeave={onPointerLeave}
              onPointerUp={onPointerUpOrCancel}
              onPointerCancel={onPointerUpOrCancel}
            >
              <rect x="0" y="0" width={W} height={H} fill="transparent" />

              {computeYTicks(min, max, yTicks).map((v, i) => {
                const y = yScale(v)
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
                      x={padL + 6}
                      y={y - 4}
                      textAnchor="start"
                      dominantBaseline="auto"
                      fontSize="12"
                      fill={MUTED}
                      className="tabular-nums"
                    >
                      {v.toFixed(2)}
                    </text>
                  </g>
                )
              })}

              <path
                d={line(basket) ?? ''}
                fill="none"
                stroke={COLORS[0]}
                strokeWidth={2.5}
              />

              {benchmarks.map((s, idx) => (
                <path
                  key={s.id}
                  d={line(s.points) ?? ''}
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
                        cy={yScale(p.v)}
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

              <line
                x1={padL}
                x2={padL + plotW}
                y1={padT + plotH}
                y2={padT + plotH}
                stroke={INK}
                strokeOpacity={0.12}
              />
              {xTickDates.map((d, i) => {
                const x = xScale(d)
                const isFirst = i === 0
                const isLast = i === xTickDates.length - 1
                const anchor = isFirst ? 'start' : isLast ? 'end' : 'middle'
                const showLabel =
                  range !== '24h' ||
                  xTickLabelEveryHours === null ||
                  isFirst ||
                  isLast ||
                  Math.round((d.getTime() - xDomainStartMs) / HOUR_MS) %
                    xTickLabelEveryHours ===
                    0
                return (
                  <g key={d.getTime()}>
                    <line
                      x1={x}
                      x2={x}
                      y1={padT + plotH}
                      y2={padT + plotH + 5}
                      stroke={INK}
                      strokeOpacity={0.12}
                    />
                    <text
                      x={x}
                      y={padT + plotH + 20}
                      textAnchor={anchor}
                      dominantBaseline="auto"
                      fontSize="12"
                      fill={MUTED}
                    >
                      {showLabel ? xTickFormatter(d) : null}
                    </text>
                  </g>
                )
              })}
            </svg>

            {tooltip && tooltipStyle ? (
              <div
                className="pointer-events-none absolute top-2"
                style={tooltipStyle}
              >
                <div className="t-panel w-[220px]" style={tooltipPanelStyle}>
                  <div className="text-t9 text-muted">
                    {fmtUtcYMD(tooltip.t)}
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
          </>
        )}
      </div>
    </div>
  )
}
