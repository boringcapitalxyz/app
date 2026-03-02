const DEFAULT_TOTAL_LENGTH = 5
const NUMERIC_INPUT_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/
const SUBSCRIPT_DIGITS: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
}

export type TokenAmountFormatKind = 'plain' | 'compact' | 'tiny'

export type FormattedTokenAmountParts = {
  kind: TokenAmountFormatKind
  text: string
  sign: '' | '-'
  main: string
  suffix?: 'K' | 'M' | 'B' | 'T'
  leadingZeroCount?: number
  significantDigits?: string
}

export type FormatTokenAmountOptions = {
  totalLength?: number
  fallback?: string
}

type CompactSpec = {
  suffix: 'K' | 'M' | 'B' | 'T'
  power: 3 | 6 | 9 | 12
}

type ParsedInput =
  | {
      kind: 'raw'
      text: string
    }
  | {
      kind: 'numeric'
      sign: '' | '-'
      abs: string
    }

function resolveTotalLength(totalLength: number | undefined): number {
  const n = Math.trunc(totalLength ?? DEFAULT_TOTAL_LENGTH)
  return n > 0 ? n : DEFAULT_TOTAL_LENGTH
}

function canonicalizePositiveDecimal(raw: string): string {
  const [wholeRaw = '0', fracRaw = ''] = raw.split('.')
  const whole = wholeRaw.replace(/^0+(?=\d)/, '') || '0'
  const frac = fracRaw.replace(/0+$/, '')

  if (!frac.length) return whole
  return `${whole}.${frac}`
}

function addOneIntegerString(input: string): string {
  const digits = input.split('')

  for (let i = digits.length - 1; i >= 0; i -= 1) {
    const next = (digits[i]?.charCodeAt(0) ?? 48) - 48 + 1
    if (next < 10) {
      digits[i] = String(next)
      return digits.join('')
    }
    digits[i] = '0'
  }

  digits.unshift('1')
  return digits.join('')
}

function normalizeNumericString(
  raw: string,
): { sign: '' | '-'; abs: string } | null {
  const trimmed = raw.trim()
  if (!NUMERIC_INPUT_RE.test(trimmed)) return null

  const sign: '' | '-' = trimmed.startsWith('-') ? '-' : ''
  const unsigned = trimmed.replace(/^[+-]/, '')

  const [mantissaRaw, exponentRaw] = unsigned.toLowerCase().split('e')
  const exponent = exponentRaw ? Number.parseInt(exponentRaw, 10) : 0
  if (!Number.isFinite(exponent)) return null

  const [wholeRaw = '0', fracRaw = ''] = mantissaRaw.split('.')
  const digitsRaw = `${wholeRaw}${fracRaw}`
  const firstNonZero = digitsRaw.search(/[1-9]/)
  const digits = firstNonZero === -1 ? '' : digitsRaw.slice(firstNonZero)

  if (!digits.length) {
    return { sign: '', abs: '0' }
  }

  const decimalPos = wholeRaw.length + exponent - firstNonZero
  let abs: string

  if (decimalPos <= 0) {
    abs = `0.${'0'.repeat(-decimalPos)}${digits}`
  } else if (decimalPos >= digits.length) {
    abs = `${digits}${'0'.repeat(decimalPos - digits.length)}`
  } else {
    abs = `${digits.slice(0, decimalPos)}.${digits.slice(decimalPos)}`
  }

  return {
    sign,
    abs: canonicalizePositiveDecimal(abs),
  }
}

function parseInput(
  value: string | number | null | undefined,
): ParsedInput | null {
  if (value === null || value === undefined) return null

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null
    const normalized = normalizeNumericString(value.toString())
    if (!normalized) return null
    return {
      kind: 'numeric',
      sign: Object.is(value, -0) ? '' : normalized.sign,
      abs: normalized.abs,
    }
  }

  const trimmed = value.trim()
  if (!trimmed.length) return null

  const normalized = normalizeNumericString(trimmed)
  if (!normalized) {
    return {
      kind: 'raw',
      text: trimmed,
    }
  }

  return {
    kind: 'numeric',
    sign: normalized.sign,
    abs: normalized.abs,
  }
}

function splitDecimal(value: string): { whole: string; frac: string } {
  const [whole = '0', frac = ''] = value.split('.')
  return { whole, frac }
}

function integerDigitCount(value: string): number {
  const { whole } = splitDecimal(value)
  return whole === '0' ? 0 : whole.length
}

function countLeadingFractionZeros(value: string): number {
  const { frac } = splitDecimal(value)
  let count = 0
  while (count < frac.length && frac[count] === '0') {
    count += 1
  }
  return count
}

function roundWholeToSignificantDigits(
  whole: string,
  significantDigits: number,
): string {
  if (whole.length <= significantDigits) return whole

  const keep = whole.slice(0, significantDigits)
  const nextDigit = whole[significantDigits]
  const shouldCarry = typeof nextDigit === 'string' && nextDigit >= '5'

  const roundedKeep = shouldCarry ? addOneIntegerString(keep) : keep
  const drop = whole.length - significantDigits

  if (roundedKeep.length > keep.length) {
    return `${roundedKeep}${'0'.repeat(Math.max(0, drop - 1))}`
  }

  return `${roundedKeep}${'0'.repeat(drop)}`
}

function roundToFractionDigits(value: string, fractionDigits: number): string {
  if (fractionDigits < 0) return value

  const { whole, frac } = splitDecimal(value)

  if (fractionDigits >= frac.length) {
    return canonicalizePositiveDecimal(value)
  }

  const keptFrac = frac.slice(0, fractionDigits)
  const nextDigit = frac[fractionDigits]
  const shouldCarry = typeof nextDigit === 'string' && nextDigit >= '5'

  let combined = `${whole}${keptFrac}`.replace(/^0+(?=\d)/, '')
  if (!combined.length) combined = '0'

  if (shouldCarry) {
    combined = addOneIntegerString(combined)
  }

  if (fractionDigits === 0) {
    return canonicalizePositiveDecimal(combined)
  }

  const padded = combined.padStart(fractionDigits + 1, '0')
  const roundedWhole = padded.slice(0, padded.length - fractionDigits)
  const roundedFrac = padded.slice(padded.length - fractionDigits)
  return canonicalizePositiveDecimal(`${roundedWhole}.${roundedFrac}`)
}

function roundToSignificant(value: string, significantDigits: number): string {
  if (value === '0') return '0'

  const intDigits = integerDigitCount(value)
  if (intDigits > 0) {
    if (intDigits > significantDigits) {
      const { whole } = splitDecimal(value)
      return roundWholeToSignificantDigits(whole, significantDigits)
    }

    const fractionDigits = Math.max(0, significantDigits - intDigits)
    return roundToFractionDigits(value, fractionDigits)
  }

  const leadingZeros = countLeadingFractionZeros(value)
  return roundToFractionDigits(value, leadingZeros + significantDigits)
}

function getCompactSpec(abs: string): CompactSpec | null {
  const digits = integerDigitCount(abs)
  if (digits >= 13) return { suffix: 'T', power: 12 }
  if (digits >= 10) return { suffix: 'B', power: 9 }
  if (digits >= 7) return { suffix: 'M', power: 6 }
  if (digits >= 4) return { suffix: 'K', power: 3 }
  return null
}

function nextCompactSpec(spec: CompactSpec): CompactSpec {
  if (spec.suffix === 'K') return { suffix: 'M', power: 6 }
  if (spec.suffix === 'M') return { suffix: 'B', power: 9 }
  return { suffix: 'T', power: 12 }
}

function moveDecimalLeft(value: string, places: number): string {
  const { whole, frac } = splitDecimal(value)
  const digits = `${whole}${frac}`
  const decimalPos = whole.length - places

  if (decimalPos <= 0) {
    return canonicalizePositiveDecimal(`0.${'0'.repeat(-decimalPos)}${digits}`)
  }

  if (decimalPos >= digits.length) {
    return canonicalizePositiveDecimal(
      `${digits}${'0'.repeat(decimalPos - digits.length)}`,
    )
  }

  return canonicalizePositiveDecimal(
    `${digits.slice(0, decimalPos)}.${digits.slice(decimalPos)}`,
  )
}

function isAtLeastOneThousand(value: string): boolean {
  return integerDigitCount(value) >= 4
}

function roundSignificantDigits(
  rawDigits: string,
  keep: number,
): {
  digits: string
  overflow: boolean
  carried: string
} {
  if (rawDigits.length <= keep) {
    return {
      digits: rawDigits,
      overflow: false,
      carried: rawDigits,
    }
  }

  const kept = rawDigits.slice(0, keep)
  const nextDigit = rawDigits[keep]
  const shouldCarry = typeof nextDigit === 'string' && nextDigit >= '5'

  if (!shouldCarry) {
    return {
      digits: kept,
      overflow: false,
      carried: kept,
    }
  }

  const carried = addOneIntegerString(kept)
  return {
    digits: carried.slice(0, keep),
    overflow: carried.length > kept.length,
    carried,
  }
}

function toSubscript(value: number): string {
  return value
    .toString()
    .split('')
    .map((digit) => SUBSCRIPT_DIGITS[digit] ?? digit)
    .join('')
}

function buildNumericParts(
  abs: string,
  sign: '' | '-',
  totalLength: number,
): FormattedTokenAmountParts {
  if (abs === '0') {
    return {
      kind: 'plain',
      sign: '',
      main: '0',
      text: '0',
    }
  }

  const compactSpec = getCompactSpec(abs)
  if (compactSpec) {
    let currentSpec = compactSpec
    for (;;) {
      const scaled = moveDecimalLeft(abs, currentSpec.power)
      const rounded = roundToSignificant(scaled, totalLength)

      if (currentSpec.suffix !== 'T' && isAtLeastOneThousand(rounded)) {
        currentSpec = nextCompactSpec(currentSpec)
        continue
      }

      const text = `${sign}${rounded}${currentSpec.suffix}`
      return {
        kind: 'compact',
        sign,
        main: rounded,
        suffix: currentSpec.suffix,
        text,
      }
    }
  }

  if (integerDigitCount(abs) === 0) {
    const leadingZeros = countLeadingFractionZeros(abs)

    if (leadingZeros >= totalLength) {
      const { frac } = splitDecimal(abs)
      const significantRaw = frac.slice(leadingZeros)
      const rounded = roundSignificantDigits(significantRaw, totalLength)

      let adjustedLeadingZeros = leadingZeros
      let significantDigits = rounded.digits

      if (rounded.overflow) {
        adjustedLeadingZeros -= 1
        if (adjustedLeadingZeros < totalLength) {
          const roundedPlain = roundToSignificant(abs, totalLength)
          return {
            kind: 'plain',
            sign,
            main: roundedPlain,
            text: `${sign}${roundedPlain}`,
          }
        }
        significantDigits = rounded.carried.slice(0, totalLength)
      }

      if (!significantDigits.length) {
        significantDigits = '0'
      }

      const text = `${sign}0.0${toSubscript(adjustedLeadingZeros)}${significantDigits}`
      return {
        kind: 'tiny',
        sign,
        main: '0.0',
        leadingZeroCount: adjustedLeadingZeros,
        significantDigits,
        text,
      }
    }
  }

  const rounded = roundToSignificant(abs, totalLength)
  return {
    kind: 'plain',
    sign,
    main: rounded,
    text: `${sign}${rounded}`,
  }
}

export function formatTokenAmountParts(
  value: string | number | null | undefined,
  options?: FormatTokenAmountOptions,
): FormattedTokenAmountParts | null {
  const parsed = parseInput(value)
  if (!parsed) return null

  if (parsed.kind === 'raw') {
    return {
      kind: 'plain',
      sign: '',
      main: parsed.text,
      text: parsed.text,
    }
  }

  const totalLength = resolveTotalLength(options?.totalLength)
  return buildNumericParts(parsed.abs, parsed.sign, totalLength)
}

export function formatTokenAmountText(
  value: string | number | null | undefined,
  options?: FormatTokenAmountOptions,
): string {
  const fallback = options?.fallback ?? '—'
  const parts = formatTokenAmountParts(value, options)
  if (!parts) return fallback
  return parts.text
}
