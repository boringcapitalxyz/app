import { useBasketDetail } from './useBasketDetail'
import type { Basket } from '@/shared/domain/types'


const TOTAL_WEIGHT_BPS = 10_000

export function BasketDetail({
  basket,
  onComponentsChange,
}: {
  basket: Basket
  onComponentsChange?: (components: Basket['components'] | null) => void
}) {
  const {
    activeBoundaryIdx,
    barRef,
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
  } = useBasketDetail({ basket, onComponentsChange })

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
          <div className="text-t10 font-bold">Weights</div>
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
                  reset()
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
                    onWeightFocus(c.assetId, c.weightBps)
                  }}
                  onChange={(e) => {
                    onWeightChange(c.assetId, idx, e.target.value)
                  }}
                  onBlur={() => {
                    onWeightBlur(c.assetId)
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
