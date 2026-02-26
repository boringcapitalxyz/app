import { useEffect, useMemo, useRef, useState } from 'react'

import { extent as d3Extent } from 'd3-array'
import { scaleLinear, scaleUtc } from 'd3-scale'
import { line as d3Line } from 'd3-shape'

import type { CSSProperties, PointerEvent, ReactNode } from 'react'
import type { BenchmarkPoint } from '@/shared/domain/types'
import type { RangeKey } from '@/shared/range'
import {
  formatMonthYearShort,
  formatMultiplier,
  formatNumber,
  formatPctChangeFromMultiplier,
  formatUtcHM,
  formatUtcMD,
  formatUtcYMD,
} from '@/shared/format'
import { rangeLabel } from '@/shared/range'
import { DAY_MS, HOUR_MS } from '@/shared/time'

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

function normalize(
  points: Array<BenchmarkPoint>,
): Array<{ t: Date; v: number }> {
  const first = points[0]?.valueUsd
  if (!first || first <= 0) return []
  return points.map((p) => ({ t: p.t, v: p.valueUsd / first }))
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

function valueAtTimestamp(
  points: Array<{ t: Date; v: number }>,
  timestampMs: number,
): number | undefined {
  return points.find((point) => point.t.getTime() === timestampMs)?.v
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
  topContent?: ReactNode
  headerRight?: ReactNode
  range: RangeKey
  interval: 'day' | 'hour'
  onRangeChange: (range: RangeKey) => void
  showRangeControls?: boolean
  bucketLabel: string
  bucketPoints: Array<BenchmarkPoint>
  benchmarkSeries: Array<Series>
}) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const svgRef = useRef<SVGSVGElement | null>(null)
  const activePointerIdRef = useRef<number | null>(null)
  const [containerWidth, setContainerWidth] = useState<number | null>(null)
  const [isScrubbing, setIsScrubbing] = useState(false)
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)
  const [hoverClientX, setHoverClientX] = useState<number | null>(null)
  const isIntraday = props.interval === 'hour'
  const showRangeControls = props.showRangeControls !== false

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

  const bucket = useMemo(
    () => normalize(props.bucketPoints),
    [props.bucketPoints],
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

  const allSeries = [bucket, ...benchmarks.map((s) => s.points)].filter(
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

  const bucketLast = bucket[bucket.length - 1]?.v
  const title =
    props.title ?? `PERFORMANCE (${rangeLabel(props.range)}, START = 1.00)`

  const n = bucket.length

  const { xDomainStart, xDomainEnd } = (() => {
    const primary =
      bucket.length > 0
        ? bucket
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

    const end = new Date()
    const start = new Date(end.getTime() - (isIntraday ? 24 * HOUR_MS : DAY_MS))
    return { xDomainStart: start, xDomainEnd: end }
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

  const hoverPoint = hoverIdx !== null ? bucket.at(hoverIdx) : null
  const hoverX = hoverPoint ? xScale(hoverPoint.t) : null

  const xTickDates = (() => {
    const maxTicks = Math.max(2, Math.floor(plotW / 120))
    const ticks = isIntraday
      ? utcHourlyTicks(xDomainStartMs, xDomainEndMs)
      : xScale.ticks(
          Math.min(
            props.range === '1y'
              ? 6
              : props.range === '3m'
                ? 6
                : props.range === '1m'
                  ? 6
                  : props.range === '7d'
                    ? 7
                    : 2,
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
    if (isIntraday) return formatUtcHM
    switch (props.range) {
      case '7d':
      case '1m':
      case '3m':
        return formatUtcMD
      case '1y':
        return formatMonthYearShort
      case '1d':
        return formatUtcHM
    }
  }, [isIntraday, props.range])

  const xTickLabelEveryHours = useMemo(() => {
    if (!isIntraday) return null
    const hours = Math.max(
      1,
      Math.round((xDomainEndMs - xDomainStartMs) / HOUR_MS),
    )
    const maxLabels = Math.max(2, Math.floor(plotW / 72))
    for (const step of [1, 2, 3, 4, 6, 8, 12, 24]) {
      if (Math.ceil(hours / step) <= maxLabels) return step
    }
    return 24
  }, [isIntraday, plotW, xDomainEndMs, xDomainStartMs])

  useEffect(() => {
    if (hoverIdx !== null && hoverIdx >= bucket.length) {
      setHoverIdx(null)
      setHoverClientX(null)
    }
  }, [bucket.length, hoverIdx])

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
    setHoverIdx(n === 1 ? 0 : nearestIndexByTime(bucket, tMs))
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
    const bucketPoint = bucket.at(hoverIdx)
    if (!bucketPoint) return null
    const hoverTimeMs = bucketPoint.t.getTime()
    const rows = [
      { label: props.bucketLabel, color: COLORS[0], v: bucketPoint.v },
      ...benchmarks.map((s, idx) => ({
        label: s.label,
        color: COLORS[(idx + 1) % COLORS.length],
        v: valueAtTimestamp(s.points, hoverTimeMs),
      })),
    ].filter(
      (r): r is TooltipRow => typeof r.v === 'number' && Number.isFinite(r.v),
    )

    return {
      t: bucketPoint.t,
      rows,
    }
  }, [benchmarks, hoverIdx, bucket, props.bucketLabel])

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
      {props.topContent ? <div className="mb-3">{props.topContent}</div> : null}

      <div className="flex flex-wrap items-baseline justify-between gap-2">
        {showRangeControls ? (
          <div className="flex flex-wrap items-baseline gap-3">
            <h2 className="t-panel-title">{title}</h2>
            <div className="flex flex-wrap gap-1">
              {(
                [
                  { key: '1d', label: '1D' },
                  { key: '7d', label: '7D' },
                  { key: '1m', label: '1M' },
                  { key: '3m', label: '3M' },
                  { key: '1y', label: '1Y' },
                ] satisfies Array<{ key: RangeKey; label: string }>
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={props.range === opt.key}
                  onClick={() => props.onRangeChange(opt.key)}
                  className={[
                    't-btn px-1 py-0.5 text-t9',
                    props.range === opt.key ? 't-btn-primary' : '',
                  ].join(' ')}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <h2 className="t-panel-title">{title}</h2>
        )}
        <div className="flex items-center gap-2 text-t9 text-muted">
          {props.headerRight}
          {bucketLast ? (
            <span>
              {`${props.bucketLabel}: ${formatPctChangeFromMultiplier(bucketLast, 1)}`}
            </span>
          ) : null}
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
                      {formatNumber(v, 2)}
                    </text>
                  </g>
                )
              })}

              <path
                d={line(bucket) ?? ''}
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
                    const hoverTimeMs = bucket.at(hoverIndex)?.t.getTime()
                    const points = [
                      { color: COLORS[0], v: bucket.at(hoverIndex)?.v },
                      ...benchmarks.map((s, seriesIdx) => ({
                        color: COLORS[(seriesIdx + 1) % COLORS.length],
                        v:
                          typeof hoverTimeMs === 'number'
                            ? valueAtTimestamp(s.points, hoverTimeMs)
                            : undefined,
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
                  !isIntraday ||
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
                    {isIntraday
                      ? `${formatUtcYMD(tooltip.t)} ${formatUtcHM(tooltip.t)}`
                      : formatUtcYMD(tooltip.t)}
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
                          {formatMultiplier(r.v, 2)}{' '}
                          {formatPctChangeFromMultiplier(r.v, 1)}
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
                <span className="font-bold">{props.bucketLabel}</span>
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
                      {last
                        ? ` (${formatPctChangeFromMultiplier(last, 1)})`
                        : ''}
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
