import { TOTAL_WEIGHT_BPS } from './bucketWeights'
import type { PointerEvent, ReactNode, RefObject } from 'react'

import type { Bucket } from '@/shared/domain/types'
import { Identifier } from '@/client/ui/components/Identifier'
import { formatBpsAsPct, formatBpsAsPctWithSymbol } from '@/shared/format'

type Boundary = {
  boundaryIdx: number
  leftPct: number
}

type BucketComponent = Bucket['components'][number]

export function BucketWeightsEditor({
  activeBoundaryIdx,
  barRef,
  boundaries,
  components,
  editingAssetId,
  errorMessage = null,
  expectedTotalBps = TOTAL_WEIGHT_BPS,
  isCustomized,
  note = 'Drag dividers or edit % to adjust allocation.',
  onAutoAdjust,
  onBoundaryPointerDown,
  onBoundaryPointerMove,
  onBoundaryPointerUpOrCancel,
  onReset,
  onWeightBlur,
  onWeightChange,
  onWeightFocus,
  readOnly = false,
  rowActions,
  totalBps,
  title = 'Weights',
  weightDrafts,
}: {
  activeBoundaryIdx: number | null
  barRef: RefObject<HTMLDivElement | null>
  boundaries: Array<Boundary>
  components: Bucket['components']
  editingAssetId: string | null
  errorMessage?: string | null
  expectedTotalBps?: number
  isCustomized?: boolean
  note?: string
  onAutoAdjust?: () => void
  onBoundaryPointerDown: (
    boundaryIdx: number,
    e: PointerEvent<HTMLDivElement>,
  ) => void
  onBoundaryPointerMove: (e: PointerEvent<HTMLDivElement>) => void
  onBoundaryPointerUpOrCancel: (e: PointerEvent<HTMLDivElement>) => void
  onReset?: () => void
  onWeightBlur: (assetId: string) => void
  onWeightChange: (assetId: string, componentIdx: number, raw: string) => void
  onWeightFocus: (assetId: string, weightBps: number) => void
  readOnly?: boolean
  rowActions?: (component: BucketComponent, idx: number) => ReactNode
  totalBps: number
  title?: string
  weightDrafts: Partial<Record<string, string>>
}) {
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <div className="text-t10 font-bold">{title}</div>
        <div className="flex items-center gap-2">
          <div
            className={[
              'text-t9 tabular-nums',
              totalBps === expectedTotalBps ? 'text-muted' : 'text-red-700',
            ].join(' ')}
          >
            Total: {formatBpsAsPctWithSymbol(totalBps, 2)}
          </div>
          {onAutoAdjust && totalBps !== expectedTotalBps && !readOnly ? (
            <button
              type="button"
              className="t-btn px-1 py-0.5 text-t9"
              onClick={onAutoAdjust}
            >
              AUTO ADJUST
            </button>
          ) : null}
          {onReset && isCustomized && !readOnly ? (
            <button
              type="button"
              className="t-btn px-1 py-0.5 text-t9"
              onClick={onReset}
            >
              Reset
            </button>
          ) : null}
        </div>
      </div>

      <div className="mt-2">
        <BucketWeightsBar
          barRef={barRef}
          boundaries={boundaries}
          components={components}
          activeBoundaryIdx={activeBoundaryIdx}
          readOnly={readOnly}
          onBoundaryPointerDown={onBoundaryPointerDown}
          onBoundaryPointerMove={onBoundaryPointerMove}
          onBoundaryPointerUpOrCancel={onBoundaryPointerUpOrCancel}
        />
        <div className="mt-1 text-t9 text-muted">{note}</div>
        {errorMessage ? (
          <div className="mt-1 text-t9 text-red-700">{errorMessage}</div>
        ) : null}
      </div>

      <BucketWeightsList
        components={components}
        editingAssetId={editingAssetId}
        onWeightBlur={onWeightBlur}
        onWeightChange={onWeightChange}
        onWeightFocus={onWeightFocus}
        readOnly={readOnly}
        rowActions={rowActions}
        weightDrafts={weightDrafts}
      />
    </div>
  )
}

function BucketWeightsBar({
  activeBoundaryIdx,
  barRef,
  boundaries,
  components,
  readOnly = false,
  onBoundaryPointerDown,
  onBoundaryPointerMove,
  onBoundaryPointerUpOrCancel,
}: {
  activeBoundaryIdx: number | null
  barRef: RefObject<HTMLDivElement | null>
  boundaries: Array<Boundary>
  components: Bucket['components']
  readOnly?: boolean
  onBoundaryPointerDown: (
    boundaryIdx: number,
    e: PointerEvent<HTMLDivElement>,
  ) => void
  onBoundaryPointerMove: (e: PointerEvent<HTMLDivElement>) => void
  onBoundaryPointerUpOrCancel: (e: PointerEvent<HTMLDivElement>) => void
}) {
  return (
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
              ['bg-ink/10', 'bg-ink/20', 'bg-ink/30', 'bg-ink/40', 'bg-ink/50'][
                idx % 5
              ],
            ].join(' ')}
            style={{ flex: c.weightBps }}
            title={`${c.token?.symbol ?? c.assetId}: ${formatBpsAsPctWithSymbol(c.weightBps, 2)}`}
          />
        ))}
      </div>

      {!readOnly
        ? boundaries.map(({ boundaryIdx, leftPct }) => (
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
          ))
        : null}
    </div>
  )
}

function BucketWeightsList({
  components,
  editingAssetId,
  onWeightBlur,
  onWeightChange,
  onWeightFocus,
  readOnly = false,
  rowActions,
  weightDrafts,
}: {
  components: Bucket['components']
  editingAssetId: string | null
  onWeightBlur: (assetId: string) => void
  onWeightChange: (assetId: string, componentIdx: number, raw: string) => void
  onWeightFocus: (assetId: string, weightBps: number) => void
  readOnly?: boolean
  rowActions?: (component: BucketComponent, idx: number) => ReactNode
  weightDrafts: Partial<Record<string, string>>
}) {
  return (
    <ul className="mt-2 space-y-1 text-t10">
      {components.map((c, idx) => (
        <li key={c.assetId} className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-2 truncate">
            {c.token?.icon ? (
              <img src={c.token.icon} alt="" className="h-4 w-4 rounded-full" />
            ) : null}
            {c.token?.symbol ? (
              <span className="truncate">{c.token.symbol}</span>
            ) : (
              <Identifier value={c.assetId} className="truncate" />
            )}
          </span>

          <span className="ml-4 flex items-center gap-2 tabular-nums">
            <span className="flex items-center gap-1">
              <input
                className="t-input w-20 px-1 py-0.5 text-right text-t10"
                aria-label={`Allocation for ${c.token?.symbol ?? c.assetId}`}
                inputMode="decimal"
                disabled={readOnly}
                value={
                  editingAssetId === c.assetId
                    ? (weightDrafts[c.assetId] ?? '')
                    : formatBpsAsPct(c.weightBps, 2)
                }
                onFocus={() => {
                  if (readOnly) return
                  onWeightFocus(c.assetId, c.weightBps)
                }}
                onChange={(e) => {
                  if (readOnly) return
                  onWeightChange(c.assetId, idx, e.target.value)
                }}
                onBlur={() => {
                  if (readOnly) return
                  onWeightBlur(c.assetId)
                }}
              />
              <span>%</span>
            </span>

            {rowActions ? rowActions(c, idx) : null}
          </span>
        </li>
      ))}
    </ul>
  )
}
