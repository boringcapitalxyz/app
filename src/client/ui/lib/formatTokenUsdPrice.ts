import { formatNumber } from '@/shared/format'

export function formatTokenUsdPrice(
  value: number | null | undefined,
  fallback: string = '-',
): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return fallback
  }

  if (value >= 1) {
    const rounded = Number(formatNumber(value, 2))
    return `$${rounded.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`
  }

  if (value >= 0.01) return `$${formatNumber(value, 4)}`
  return `$${formatNumber(value, 6)}`
}
