export { summarizeSeriesPerformance } from '@/shared/pnl/seriesPerformance'

function normalizeFiniteNumber(value: number): number {
  return Number.isFinite(value) ? value : 0
}

export function computePnlPct(args: {
  investedUsd: number
  pnlUsd: number
}): number {
  const investedUsd = normalizeFiniteNumber(args.investedUsd)
  const pnlUsd = normalizeFiniteNumber(args.pnlUsd)
  if (investedUsd <= 0) return 0
  return (pnlUsd / investedUsd) * 100
}

export function computePnlFromInvestedAndReturn(args: {
  investedUsd: number
  returnPct: number
}): {
  investedUsd: number
  valueUsd: number
  pnlUsd: number
  pnlPct: number
} {
  const investedUsd = normalizeFiniteNumber(args.investedUsd)
  const returnPct = normalizeFiniteNumber(args.returnPct)

  const valueUsd = investedUsd * (1 + returnPct)
  const pnlUsd = valueUsd - investedUsd
  const pnlPct = computePnlPct({ investedUsd, pnlUsd })

  return {
    investedUsd,
    valueUsd,
    pnlUsd,
    pnlPct,
  }
}
