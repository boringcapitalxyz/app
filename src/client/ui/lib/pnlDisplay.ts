import { signedColorClass } from './signedColorClass'

import {
  formatReturnPct,
  formatSignedPct,
  formatSignedUsdWithSymbol,
} from '@/shared/format'

type PnlNumeric = number | string | null | undefined

function toFiniteNumber(value: PnlNumeric): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) ? parsed : null
}

export function formatSignedPnlUsd(
  value: PnlNumeric,
  fallback: string = '-',
): string {
  const numeric = toFiniteNumber(value)
  return formatSignedUsdWithSymbol(numeric, fallback)
}

export function formatSignedPnlPctFromPercent(
  value: PnlNumeric,
  digits: number = 2,
  fallback: string = '-',
): string {
  const numeric = toFiniteNumber(value)
  if (numeric === null) return fallback
  return `${formatSignedPct(numeric, digits)}%`
}

export function formatSignedPnlPctFromReturn(
  value: PnlNumeric,
  digits: number = 2,
  fallback: string = '-',
): string {
  const numeric = toFiniteNumber(value)
  if (numeric === null) return fallback
  return formatReturnPct(numeric, digits)
}

export function pnlToneClass(
  value: PnlNumeric,
  options?: Parameters<typeof signedColorClass>[1],
): string {
  const numeric = toFiniteNumber(value)
  if (numeric === null) return options?.neutral ?? 'text-muted'
  return signedColorClass(numeric, options) ?? options?.neutral ?? 'text-muted'
}
