import type { QuotePreview as QuotePreviewType } from '@/shared/domain/types'
import { Identifier } from '@/client/ui/components/Identifier'
import { formatUsd, parseUsd } from '@/shared/format'

export function QuotePreview({ preview }: { preview: QuotePreviewType }) {
  const isCloseQuote = preview.kind === 'EXIT'
  const fundingLabel = preview.fundingToken?.symbol ?? preview.fundingTokenId
  const fundingIcon = preview.fundingToken?.icon

  const feesUsd = (() => {
    if (preview.legs.length === 0) return null

    let totalInUsd = 0
    let totalOutUsd = 0

    for (const leg of preview.legs) {
      if (!leg.spendAmountUsd || !leg.estimatedOutAmountUsd) return null
      totalInUsd += parseUsd(leg.spendAmountUsd)
      totalOutUsd += parseUsd(leg.estimatedOutAmountUsd)
    }

    const est = totalInUsd - totalOutUsd
    if (!Number.isFinite(est)) return null
    return Math.max(0, est)
  })()

  return (
    <section className="t-panel">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="t-panel-title">QUOTE PREVIEW</h2>
        <div className="text-t9 text-muted">
          slippage: <span className="font-bold">{preview.slippageBps}</span> bps
        </div>
      </div>

      <div className="mt-3 text-t10">
        <div className="flex items-center justify-between">
          <span className="font-bold">
            {isCloseQuote ? 'Receive token' : 'Funding'}
          </span>
          <span className="flex items-center gap-2 truncate">
            {fundingIcon ? (
              <img src={fundingIcon} alt="" className="h-4 w-4 rounded-full" />
            ) : null}
            <span className="truncate">{fundingLabel}</span>
          </span>
        </div>
        <div className="mt-1 flex items-center justify-between">
          <span className="font-bold">{isCloseQuote ? 'Sell' : 'Spend'}</span>
          <span className="tabular-nums">{preview.spendAmount}</span>
        </div>
        <div className="mt-1 flex items-center justify-between">
          <span className="font-bold">Est. fees</span>
          <span className="tabular-nums">
            {feesUsd === null ? '—' : `$${formatUsd(feesUsd)}`}
          </span>
        </div>
      </div>

      <div className="mt-4 text-t10">
        <div className="font-bold">
          {isCloseQuote
            ? 'Leg exits (EXACT_INPUT)'
            : 'Leg allocations (EXACT_INPUT)'}
        </div>
        <ul className="mt-2 space-y-1">
          {preview.legs.map((leg, idx) => (
            <li
              key={`${leg.assetId}:${idx}`}
              className="flex items-center justify-between"
            >
              <span className="flex items-center gap-2 truncate">
                {leg.token?.icon ? (
                  <img
                    src={leg.token.icon}
                    alt=""
                    className="h-4 w-4 rounded-full"
                  />
                ) : null}
                {leg.token?.symbol ? (
                  <span className="truncate">{leg.token.symbol}</span>
                ) : (
                  <Identifier value={leg.assetId} className="truncate" />
                )}
              </span>
              <span className="ml-4 tabular-nums">
                {leg.spendAmount}
                {leg.estimatedOutAmountFormatted
                  ? ` → ${leg.estimatedOutAmountFormatted}`
                  : null}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <p className="mt-4 text-t9 text-muted">{preview.disclaimer}</p>
    </section>
  )
}
