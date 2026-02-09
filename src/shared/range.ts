import { DAY_MS } from './time'

export type RangeKey = '1d' | '7d' | '1m' | '3m' | '1y'

export function rangeKeyFromDays(days: number): RangeKey {
  if (days <= 1) return '1d'
  if (days <= 7) return '7d'
  if (days <= 30) return '1m'
  if (days <= 90) return '3m'
  return '1y'
}

export function rangeWindowMs(range: RangeKey): number {
  switch (range) {
    case '1d':
      return 1 * DAY_MS
    case '7d':
      return 7 * DAY_MS
    case '1m':
      return 30 * DAY_MS
    case '3m':
      return 90 * DAY_MS
    case '1y':
      return 365 * DAY_MS
  }
}

export function rangeLabel(range: RangeKey): string {
  switch (range) {
    case '1d':
      return '1D'
    case '7d':
      return '7D'
    case '1m':
      return '1M'
    case '3m':
      return '3M'
    case '1y':
      return '1Y'
  }
}
