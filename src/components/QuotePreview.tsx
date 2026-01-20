import type { QuotePreview as QuotePreviewType } from '@/domain/types'

export function QuotePreview({ preview }: { preview: QuotePreviewType }) {
  return (
    <section className="border-2 border-black bg-white p-4 shadow-[4px_4px_0_0_rgba(0,0,0,1)]">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-lg font-bold">Quote Preview</h2>
        <div className="text-xs opacity-80">
          slippage: <span className="font-bold">{preview.slippageBps}</span> bps
        </div>
      </div>

      <div className="mt-3 text-sm">
        <div className="flex items-center justify-between">
          <span className="font-bold">Funding</span>
          <span className="truncate">{preview.fundingTokenId}</span>
        </div>
        <div className="mt-1 flex items-center justify-between">
          <span className="font-bold">Spend</span>
          <span className="tabular-nums">{preview.spendAmount}</span>
        </div>
      </div>

      <div className="mt-4 text-sm">
        <div className="font-bold">Leg allocations (EXACT_INPUT)</div>
        <ul className="mt-2 space-y-1">
          {preview.legs.map((leg) => (
            <li key={leg.assetId} className="flex items-center justify-between">
              <span className="truncate">{leg.assetId}</span>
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

      <p className="mt-4 text-xs opacity-70">{preview.disclaimer}</p>
    </section>
  )
}
