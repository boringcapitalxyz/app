const EM_DASH = '\u2014'
const ELLIPSIS = '\u2026'

function formatFallback(digits: number): string {
  if (!Number.isInteger(digits) || digits < 0) return '0'
  if (digits === 0) return '0'
  return `0.${'0'.repeat(digits)}`
}

export function formatNumber(value: number, digits: number): string {
  if (!Number.isFinite(value)) return formatFallback(digits)
  return value.toFixed(digits)
}

export function parseUsd(raw: string | undefined): number {
  if (!raw) return 0
  const n = Number(raw)
  if (!Number.isFinite(n)) return 0
  return n
}

export function parseUsdNumber(raw: number | undefined): number {
  if (typeof raw !== 'number') return 0
  if (!Number.isFinite(raw)) return 0
  return raw
}

export function formatUsd(amount: number): string {
  return formatNumber(amount, 2)
}

export function formatUsdWithSymbol(amount: number): string {
  return `$${formatUsd(amount)}`
}

export function formatNullableUsdWithSymbol(
  amount: number | null | undefined,
  fallback: string = '-',
): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return fallback
  return formatUsdWithSymbol(amount)
}

export function formatSignedUsdWithSymbol(
  amount: number | null | undefined,
  fallback: string = '-',
): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return fallback
  const abs = formatUsdWithSymbol(Math.abs(amount))
  if (amount > 0) return `+${abs}`
  if (amount < 0) return `-${abs}`
  return abs
}

// Percent value (already in percent units), without the `%` suffix.
export function formatPct(pct: number, digits: number = 2): string {
  return formatNumber(pct, digits)
}

// Percent value (already in percent units), with an explicit `+` when positive.
// The `%` suffix is not included.
export function formatSignedPct(pct: number, digits: number = 2): string {
  if (!Number.isFinite(pct)) return EM_DASH
  const sign = pct > 0 ? '+' : ''
  return `${sign}${formatPct(pct, digits)}`
}

// Percent value from a ratio (0.12 => +12.00%).
export function formatReturnPct(returnPct: number, digits: number = 2): string {
  if (!Number.isFinite(returnPct)) return EM_DASH
  const v = returnPct * 100
  const sign = v > 0 ? '+' : ''
  return `${sign}${formatNumber(v, digits)}%`
}

// Basis points (10000 = 100.00%), without the `%` suffix.
export function formatBpsAsPct(bps: number, digits: number = 2): string {
  if (!Number.isFinite(bps)) return formatFallback(digits)
  return formatNumber(bps / 100, digits)
}

// Basis points (10000 = 100.00%), with the `%` suffix.
export function formatBpsAsPctWithSymbol(
  bps: number,
  digits: number = 2,
): string {
  return `${formatBpsAsPct(bps, digits)}%`
}

// Basis points (10000 = 100%), clamped and formatted for compact display.
// Mirrors the OG image behavior: >= 10% => 1 decimal, else 2 decimals.
export function formatClampedBpsAsPctWithSymbol(bps: number): string {
  if (!Number.isFinite(bps)) return `${formatFallback(2)}%`
  const pct = Math.max(0, Math.min(100, bps / 100))
  const digits = pct >= 10 ? 1 : 2
  return `${formatNumber(pct, digits)}%`
}

export function formatMultiplier(x: number, digits: number = 2): string {
  if (!Number.isFinite(x)) return EM_DASH
  return `${formatNumber(x, digits)}x`
}

// (1.05 => +5.0%)
export function formatPctChangeFromMultiplier(
  x: number,
  digits: number = 1,
): string {
  if (!Number.isFinite(x)) return EM_DASH
  const pct = (x - 1) * 100
  const sign = pct > 0 ? '+' : ''
  return `${sign}${formatNumber(pct, digits)}%`
}

export function formatUtcYMD(d: Date): string {
  return d.toISOString().slice(0, 10)
}

export function formatUtcHourKey(d: Date): string {
  return d.toISOString().slice(0, 13)
}

export function formatUtcMD(d: Date): string {
  return d.toISOString().slice(5, 10)
}

export function formatUtcHM(d: Date): string {
  return d.toISOString().slice(11, 16)
}

export function formatLocalDateTime(
  d: Date,
  options: Intl.DateTimeFormatOptions,
): string {
  return d.toLocaleString(undefined, options)
}

export function formatLocalDateTimeShort(d: Date): string {
  return formatLocalDateTime(d, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatLocalMonthDayTime(d: Date): string {
  return formatLocalDateTime(d, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

const MONTH_YEAR_FMT = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  year: '2-digit',
})

export function formatMonthYearShort(d: Date): string {
  return MONTH_YEAR_FMT.format(d)
}

export function truncateMiddle(
  value: string,
  maxChars: number,
  marker: string = ELLIPSIS,
): string {
  const text = value.trim()
  if (!text) return text
  if (text.length <= maxChars) return text

  const safeMax = Math.max(0, Math.trunc(maxChars))
  if (safeMax <= marker.length) return marker.slice(0, safeMax)

  const remaining = safeMax - marker.length
  const keepLeft = Math.ceil(remaining / 2)
  const keepRight = Math.floor(remaining / 2)

  return `${text.slice(0, keepLeft)}${marker}${text.slice(text.length - keepRight)}`
}

export function formatShortId(value: string, startChars: number = 8): string {
  const raw = value.trim()
  if (!raw) return raw

  const keep = Math.max(0, Math.trunc(startChars))
  if (raw.length <= keep) return raw

  return `${raw.slice(0, keep)}${ELLIPSIS}`
}

export function formatShortAddress(
  value: string,
  startChars: number = 4,
  endChars: number = 4,
): string {
  const raw = value.trim()
  const start = Math.max(0, startChars)
  const end = Math.max(0, endChars)

  if (!raw) return raw

  const minLength = start + end + 3
  if (raw.length <= minLength) return raw

  return `${raw.slice(0, start)}...${raw.slice(-end)}`
}
