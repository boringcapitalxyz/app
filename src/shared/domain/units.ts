const DECIMAL_STRING_RE = /^\d+(\.\d+)?$/

export function convertBaseUnits(
  amount: bigint,
  fromDecimals: number,
  toDecimals: number,
): bigint {
  if (!Number.isInteger(fromDecimals) || fromDecimals < 0) {
    throw new Error('Invalid decimals')
  }
  if (!Number.isInteger(toDecimals) || toDecimals < 0) {
    throw new Error('Invalid decimals')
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
    throw new Error('Invalid decimals')
  }
  if (!DECIMAL_STRING_RE.test(amount)) {
    throw new Error('Expected a decimal string')
  }

  const [whole = '0', fracRaw = ''] = amount.split('.')
  if (fracRaw.length > decimals) {
    throw new Error(`Too many decimal places (max ${decimals})`)
  }

  const frac = fracRaw.padEnd(decimals, '0')
  const combined = `${whole}${frac}`.replace(/^0+(?=\d)/, '')
  return BigInt(combined.length ? combined : '0')
}

export function formatBaseUnits(amount: bigint, decimals: number): string {
  if (!Number.isInteger(decimals) || decimals < 0) {
    throw new Error('Invalid decimals')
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
