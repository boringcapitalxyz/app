const DECIMAL_STRING_RE = /^\d+(\.\d+)?$/

export type UnitsErrorReason =
  | 'INVALID_DECIMALS'
  | 'INVALID_DECIMAL_STRING'
  | 'TOO_MANY_DECIMAL_PLACES'

function buildUnitsErrorMessage(args: {
  reason: UnitsErrorReason
  maxDecimalPlaces?: number
}): string {
  switch (args.reason) {
    case 'INVALID_DECIMALS':
      return 'Invalid decimals'
    case 'INVALID_DECIMAL_STRING':
      return 'Expected a decimal string'
    case 'TOO_MANY_DECIMAL_PLACES':
      return `Too many decimal places (max ${args.maxDecimalPlaces ?? 0})`
  }
}

export class UnitsError extends Error {
  readonly reason: UnitsErrorReason
  readonly maxDecimalPlaces?: number

  constructor(args: { reason: UnitsErrorReason; maxDecimalPlaces?: number }) {
    super(buildUnitsErrorMessage(args))
    this.name = 'UnitsError'
    this.reason = args.reason
    this.maxDecimalPlaces = args.maxDecimalPlaces
  }
}

export function isUnitsError(err: unknown): err is UnitsError {
  return err instanceof UnitsError
}

export function convertBaseUnits(
  amount: bigint,
  fromDecimals: number,
  toDecimals: number,
): bigint {
  if (!Number.isInteger(fromDecimals) || fromDecimals < 0) {
    throw new UnitsError({ reason: 'INVALID_DECIMALS' })
  }
  if (!Number.isInteger(toDecimals) || toDecimals < 0) {
    throw new UnitsError({ reason: 'INVALID_DECIMALS' })
  }

  if (fromDecimals === toDecimals) return amount

  if (fromDecimals < toDecimals) {
    const factor = 10n ** BigInt(toDecimals - fromDecimals)
    return amount * factor
  }

  const factor = 10n ** BigInt(fromDecimals - toDecimals)
  return amount / factor
}

export function decimalToBaseUnits(amount: string, decimals: number): bigint {
  if (!Number.isInteger(decimals) || decimals < 0) {
    throw new UnitsError({ reason: 'INVALID_DECIMALS' })
  }
  if (!DECIMAL_STRING_RE.test(amount)) {
    throw new UnitsError({ reason: 'INVALID_DECIMAL_STRING' })
  }

  const [whole = '0', fracRaw = ''] = amount.split('.')
  if (fracRaw.length > decimals) {
    throw new UnitsError({
      reason: 'TOO_MANY_DECIMAL_PLACES',
      maxDecimalPlaces: decimals,
    })
  }

  const frac = fracRaw.padEnd(decimals, '0')
  const combined = `${whole}${frac}`.replace(/^0+(?=\d)/, '')
  return BigInt(combined.length ? combined : '0')
}

export function formatBaseUnits(amount: bigint, decimals: number): string {
  if (!Number.isInteger(decimals) || decimals < 0) {
    throw new UnitsError({ reason: 'INVALID_DECIMALS' })
  }

  if (decimals === 0) return amount.toString()

  const isNegative = amount < 0n
  const n = isNegative ? -amount : amount

  const base = 10n ** BigInt(decimals)
  const whole = n / base
  const frac = (n % base).toString().padStart(decimals, '0')
  const fracTrimmed = frac.replace(/0+$/, '')

  const result = fracTrimmed.length ? `${whole}.${fracTrimmed}` : `${whole}`
  return isNegative ? `-${result}` : result
}
