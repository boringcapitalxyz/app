const FUNDING_RAIL_WIDTH = 28

function toRailCells(value: bigint, scale: bigint, width: number): number {
  if (width <= 0) return 0
  if (value <= 0n) return 0
  if (scale <= 0n) return width
  if (value >= scale) return width
  return Number((value * BigInt(width) + scale - 1n) / scale)
}

function buildFundingRail(args: {
  availableBaseCanonical: bigint
  requestedBaseCanonical: bigint
  scaleBaseCanonical: bigint
  width: number
}): string {
  const {
    availableBaseCanonical,
    requestedBaseCanonical,
    scaleBaseCanonical,
    width,
  } = args

  const availableCells = toRailCells(
    availableBaseCanonical,
    scaleBaseCanonical,
    width,
  )
  const requestedCells = toRailCells(
    requestedBaseCanonical,
    scaleBaseCanonical,
    width,
  )
  const fundedCells = Math.min(availableCells, requestedCells)

  const chars: Array<string> = Array.from({ length: width }, (_, index) => {
    if (index < fundedCells) return '#'
    if (index < requestedCells) return '-'
    return '.'
  })

  const markerIndex = Math.min(Math.max(requestedCells - 1, 0), width - 1)
  chars[markerIndex] = '|'
  return chars.join('')
}

export function BasketOrderFundingRail({
  requestedBaseCanonical,
  intentsAvailableBaseCanonical,
  totalAvailableBaseCanonical,
  intentsUsableFormatted,
  intentsMaxSpendAmount,
  totalAvailableFormatted,
  requestedAmountFormatted,
  spendAmount,
  missingIntentsBalanceFormatted,
  missingTotalBalanceFormatted,
}: {
  requestedBaseCanonical: bigint | null
  intentsAvailableBaseCanonical: bigint | null
  totalAvailableBaseCanonical: bigint | null
  intentsUsableFormatted: string | null
  intentsMaxSpendAmount: string | null
  totalAvailableFormatted: string | null
  requestedAmountFormatted: string | null
  spendAmount: string
  missingIntentsBalanceFormatted: string | null
  missingTotalBalanceFormatted: string | null
}) {
  const railScaleBaseCanonical = [
    requestedBaseCanonical ?? 0n,
    intentsAvailableBaseCanonical ?? 0n,
    totalAvailableBaseCanonical ?? 0n,
    1n,
  ].reduce((max, next) => (next > max ? next : max), 0n)

  const intentsRail =
    requestedBaseCanonical !== null && intentsAvailableBaseCanonical !== null
      ? buildFundingRail({
          availableBaseCanonical: intentsAvailableBaseCanonical,
          requestedBaseCanonical,
          scaleBaseCanonical: railScaleBaseCanonical,
          width: FUNDING_RAIL_WIDTH,
        })
      : null

  const totalRail =
    requestedBaseCanonical !== null && totalAvailableBaseCanonical !== null
      ? buildFundingRail({
          availableBaseCanonical: totalAvailableBaseCanonical,
          requestedBaseCanonical,
          scaleBaseCanonical: railScaleBaseCanonical,
          width: FUNDING_RAIL_WIDTH,
        })
      : null

  return (
    <div className="min-w-0 flex-1 text-t9 text-muted">
      <div className="t-panel overflow-x-auto p-2 font-mono">
        <div className="min-w-max space-y-1">
          <div className="text-ink">Intents [{intentsRail ?? '—'}]</div>
          <div className="text-ink">Total [{totalRail ?? '—'}]</div>
          <div># funded - deposit-needed . extra-liquidity | requested</div>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        <div>
          Usable (Intents):{' '}
          <span className="font-mono tabular-nums text-ink">
            {intentsUsableFormatted ?? intentsMaxSpendAmount ?? '—'}
          </span>
        </div>
        <div>
          Available (Intents + wallet):{' '}
          <span className="font-mono tabular-nums text-ink">
            {totalAvailableFormatted ?? '—'}
          </span>
        </div>
        <div>
          Requested:{' '}
          <span className="font-mono tabular-nums text-ink">
            {requestedAmountFormatted ?? (spendAmount.trim() || '—')}
          </span>
        </div>
        <div>
          Shortfall (Deposit to Intents):{' '}
          <span className="font-mono tabular-nums text-ink">
            {missingIntentsBalanceFormatted ?? '0'}
          </span>
        </div>
        <div>
          Shortfall (Total Intents + wallet):{' '}
          <span className="font-mono tabular-nums text-ink">
            {missingTotalBalanceFormatted ?? '0'}
          </span>
        </div>
      </div>
    </div>
  )
}
