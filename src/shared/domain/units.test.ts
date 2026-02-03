import { describe, expect, it } from 'vitest'

import { convertBaseUnits, decimalToBaseUnits, formatBaseUnits } from './units'

describe('units', () => {
  describe('decimalToBaseUnits', () => {
    describe('basic conversions', () => {
      it('converts "1.5" with 18 decimals', () => {
        expect(decimalToBaseUnits('1.5', 18)).toBe(1500000000000000000n)
      })

      it('converts "1" with 18 decimals', () => {
        expect(decimalToBaseUnits('1', 18)).toBe(1000000000000000000n)
      })

      it('converts "0.1" with 18 decimals', () => {
        expect(decimalToBaseUnits('0.1', 18)).toBe(100000000000000000n)
      })

      it('converts "123.456" with 6 decimals (USDC-like)', () => {
        expect(decimalToBaseUnits('123.456', 6)).toBe(123456000n)
      })

      it('converts "100" with 8 decimals (BTC-like)', () => {
        expect(decimalToBaseUnits('100', 8)).toBe(10000000000n)
      })

      it('converts with 0 decimals', () => {
        expect(decimalToBaseUnits('42', 0)).toBe(42n)
      })
    })

    describe('edge cases: zero values', () => {
      it('converts "0" correctly', () => {
        expect(decimalToBaseUnits('0', 18)).toBe(0n)
      })

      it('converts "0.0" correctly', () => {
        expect(decimalToBaseUnits('0.0', 18)).toBe(0n)
      })

      it('converts "0.000000" correctly', () => {
        expect(decimalToBaseUnits('0.000000', 18)).toBe(0n)
      })

      it('converts "0.0" with 0 decimals', () => {
        expect(decimalToBaseUnits('0', 0)).toBe(0n)
      })
    })

    describe('edge cases: leading zeros', () => {
      it('handles leading zeros in whole part', () => {
        expect(decimalToBaseUnits('007', 18)).toBe(7000000000000000000n)
      })

      it('handles leading zeros in fractional part', () => {
        expect(decimalToBaseUnits('1.007', 18)).toBe(1007000000000000000n)
      })

      it('handles "00.00"', () => {
        expect(decimalToBaseUnits('00.00', 18)).toBe(0n)
      })
    })

    describe('edge cases: trailing zeros', () => {
      it('handles trailing zeros in fractional part', () => {
        expect(decimalToBaseUnits('1.500', 18)).toBe(1500000000000000000n)
      })

      it('handles "1.0"', () => {
        expect(decimalToBaseUnits('1.0', 18)).toBe(1000000000000000000n)
      })

      it('handles "10.0"', () => {
        expect(decimalToBaseUnits('10.0', 18)).toBe(10000000000000000000n)
      })
    })

    describe('large numbers (bigint edge cases)', () => {
      it('handles very large whole numbers', () => {
        expect(decimalToBaseUnits('999999999999999999', 18)).toBe(
          999999999999999999000000000000000000n,
        )
      })

      it('handles maximum precision for 18 decimals', () => {
        expect(decimalToBaseUnits('1.123456789012345678', 18)).toBe(
          1123456789012345678n,
        )
      })

      it('handles numbers exceeding JS Number.MAX_SAFE_INTEGER', () => {
        // 10^20 > Number.MAX_SAFE_INTEGER (about 9 * 10^15)
        expect(decimalToBaseUnits('100', 18)).toBe(100000000000000000000n)
      })
    })

    describe('error cases: invalid decimal strings', () => {
      it('throws on empty string', () => {
        expect(() => decimalToBaseUnits('', 18)).toThrow(
          'Expected a decimal string',
        )
      })

      it('throws on negative numbers', () => {
        expect(() => decimalToBaseUnits('-1.5', 18)).toThrow(
          'Expected a decimal string',
        )
      })

      it('throws on non-numeric strings', () => {
        expect(() => decimalToBaseUnits('abc', 18)).toThrow(
          'Expected a decimal string',
        )
      })

      it('throws on strings with spaces', () => {
        expect(() => decimalToBaseUnits('1 .5', 18)).toThrow(
          'Expected a decimal string',
        )
      })

      it('throws on strings with multiple decimal points', () => {
        expect(() => decimalToBaseUnits('1.2.3', 18)).toThrow(
          'Expected a decimal string',
        )
      })

      it('throws on strings with scientific notation', () => {
        expect(() => decimalToBaseUnits('1e18', 18)).toThrow(
          'Expected a decimal string',
        )
      })

      it('throws on strings with leading decimal point', () => {
        expect(() => decimalToBaseUnits('.5', 18)).toThrow(
          'Expected a decimal string',
        )
      })

      it('throws on strings with trailing decimal point', () => {
        expect(() => decimalToBaseUnits('5.', 18)).toThrow(
          'Expected a decimal string',
        )
      })
    })

    describe('error cases: invalid decimals parameter', () => {
      it('throws on negative decimals', () => {
        expect(() => decimalToBaseUnits('1.5', -1)).toThrow('Invalid decimals')
      })

      it('throws on non-integer decimals', () => {
        expect(() => decimalToBaseUnits('1.5', 1.5)).toThrow('Invalid decimals')
      })

      it('throws on NaN decimals', () => {
        expect(() => decimalToBaseUnits('1.5', NaN)).toThrow('Invalid decimals')
      })

      it('throws on Infinity decimals', () => {
        expect(() => decimalToBaseUnits('1.5', Infinity)).toThrow(
          'Invalid decimals',
        )
      })
    })

    describe('error cases: too many decimal places', () => {
      it('throws when fractional part exceeds allowed decimals', () => {
        expect(() => decimalToBaseUnits('1.123', 2)).toThrow(
          'Too many decimal places (max 2)',
        )
      })

      it('throws when 19 decimal places provided for 18 decimals', () => {
        expect(() => decimalToBaseUnits('1.1234567890123456789', 18)).toThrow(
          'Too many decimal places (max 18)',
        )
      })

      it('throws when any decimal places provided for 0 decimals', () => {
        expect(() => decimalToBaseUnits('1.1', 0)).toThrow(
          'Too many decimal places (max 0)',
        )
      })
    })
  })

  describe('formatBaseUnits', () => {
    describe('basic conversions', () => {
      it('formats 1.5 ETH (18 decimals)', () => {
        expect(formatBaseUnits(1500000000000000000n, 18)).toBe('1.5')
      })

      it('formats 1 ETH (18 decimals)', () => {
        expect(formatBaseUnits(1000000000000000000n, 18)).toBe('1')
      })

      it('formats 0.1 ETH (18 decimals)', () => {
        expect(formatBaseUnits(100000000000000000n, 18)).toBe('0.1')
      })

      it('formats 123.456 USDC (6 decimals)', () => {
        expect(formatBaseUnits(123456000n, 6)).toBe('123.456')
      })

      it('formats with 0 decimals', () => {
        expect(formatBaseUnits(42n, 0)).toBe('42')
      })
    })

    describe('edge cases: zero values', () => {
      it('formats 0n correctly', () => {
        expect(formatBaseUnits(0n, 18)).toBe('0')
      })

      it('formats 0n with 0 decimals', () => {
        expect(formatBaseUnits(0n, 0)).toBe('0')
      })
    })

    describe('edge cases: trailing zeros trimming', () => {
      it('trims trailing zeros in fractional part', () => {
        expect(formatBaseUnits(1500000000000000000n, 18)).toBe('1.5')
      })

      it('trims all fractional zeros for whole numbers', () => {
        expect(formatBaseUnits(1000000000000000000n, 18)).toBe('1')
      })

      it('preserves significant trailing zeros', () => {
        expect(formatBaseUnits(1001000000000000000n, 18)).toBe('1.001')
      })
    })

    describe('large numbers (bigint edge cases)', () => {
      it('handles very large amounts', () => {
        expect(formatBaseUnits(999999999999999999000000000000000000n, 18)).toBe(
          '999999999999999999',
        )
      })

      it('handles maximum precision for 18 decimals', () => {
        expect(formatBaseUnits(1123456789012345678n, 18)).toBe(
          '1.123456789012345678',
        )
      })

      it('handles numbers exceeding JS Number.MAX_SAFE_INTEGER', () => {
        expect(formatBaseUnits(100000000000000000000n, 18)).toBe('100')
      })
    })

    describe('small fractional amounts', () => {
      it('formats smallest unit (wei)', () => {
        expect(formatBaseUnits(1n, 18)).toBe('0.000000000000000001')
      })

      it('formats very small amounts correctly', () => {
        expect(formatBaseUnits(123n, 18)).toBe('0.000000000000000123')
      })
    })

    describe('negative amount handling', () => {
      it('formats negative whole number', () => {
        expect(formatBaseUnits(-1000000000000000000n, 18)).toBe('-1')
      })

      it('formats negative fractional number', () => {
        expect(formatBaseUnits(-1500000000000000000n, 18)).toBe('-1.5')
      })

      it('formats negative with small fractional part', () => {
        expect(formatBaseUnits(-100000000000000000n, 18)).toBe('-0.1')
      })

      it('formats negative smallest unit', () => {
        expect(formatBaseUnits(-1n, 18)).toBe('-0.000000000000000001')
      })

      it('formats negative with 0 decimals', () => {
        expect(formatBaseUnits(-42n, 0)).toBe('-42')
      })

      it('formats -0n as 0', () => {
        expect(formatBaseUnits(-0n, 18)).toBe('0')
      })
    })

    describe('error cases: invalid decimals parameter', () => {
      it('throws on negative decimals', () => {
        expect(() => formatBaseUnits(1000n, -1)).toThrow('Invalid decimals')
      })

      it('throws on non-integer decimals', () => {
        expect(() => formatBaseUnits(1000n, 1.5)).toThrow('Invalid decimals')
      })

      it('throws on NaN decimals', () => {
        expect(() => formatBaseUnits(1000n, NaN)).toThrow('Invalid decimals')
      })

      it('throws on Infinity decimals', () => {
        expect(() => formatBaseUnits(1000n, Infinity)).toThrow(
          'Invalid decimals',
        )
      })
    })
  })

  describe('convertBaseUnits', () => {
    it('upscales base units from 6 -> 8 decimals', () => {
      expect(convertBaseUnits(123n, 6, 8)).toBe(12300n)
    })

    it('downscales base units from 8 -> 6 decimals (truncates)', () => {
      expect(convertBaseUnits(123456789n, 8, 6)).toBe(1234567n)
    })

    it('does not increase amount after downscale+upscale round-trip', () => {
      const original = 123456789n
      const roundTripped = convertBaseUnits(
        convertBaseUnits(original, 8, 6),
        6,
        8,
      )
      expect(roundTripped).toBeLessThanOrEqual(original)
    })

    it('throws on invalid decimals', () => {
      expect(() => convertBaseUnits(1n, -1, 6)).toThrow('Invalid decimals')
      expect(() => convertBaseUnits(1n, 6, 1.5)).toThrow('Invalid decimals')
    })
  })

  describe('round-trip testing', () => {
    it('preserves "1.5" with 18 decimals', () => {
      const original = '1.5'
      const baseUnits = decimalToBaseUnits(original, 18)
      const formatted = formatBaseUnits(baseUnits, 18)
      expect(formatted).toBe(original)
    })

    it('preserves "0" with 18 decimals', () => {
      const original = '0'
      const baseUnits = decimalToBaseUnits(original, 18)
      const formatted = formatBaseUnits(baseUnits, 18)
      expect(formatted).toBe(original)
    })

    it('preserves "1" with 18 decimals', () => {
      const original = '1'
      const baseUnits = decimalToBaseUnits(original, 18)
      const formatted = formatBaseUnits(baseUnits, 18)
      expect(formatted).toBe(original)
    })

    it('preserves "0.123456789012345678" with 18 decimals', () => {
      const original = '0.123456789012345678'
      const baseUnits = decimalToBaseUnits(original, 18)
      const formatted = formatBaseUnits(baseUnits, 18)
      expect(formatted).toBe(original)
    })

    it('preserves "999999999999.123456" with 6 decimals', () => {
      const original = '999999999999.123456'
      const baseUnits = decimalToBaseUnits(original, 6)
      const formatted = formatBaseUnits(baseUnits, 6)
      expect(formatted).toBe(original)
    })

    it('normalizes "1.50" to "1.5" (trailing zeros trimmed)', () => {
      const input = '1.50'
      const baseUnits = decimalToBaseUnits(input, 18)
      const formatted = formatBaseUnits(baseUnits, 18)
      expect(formatted).toBe('1.5')
    })

    it('normalizes "01" to "1" (leading zeros trimmed)', () => {
      const input = '01'
      const baseUnits = decimalToBaseUnits(input, 18)
      const formatted = formatBaseUnits(baseUnits, 18)
      expect(formatted).toBe('1')
    })

    it('normalizes "1.0" to "1"', () => {
      const input = '1.0'
      const baseUnits = decimalToBaseUnits(input, 18)
      const formatted = formatBaseUnits(baseUnits, 18)
      expect(formatted).toBe('1')
    })

    it('preserves value with 0 decimals', () => {
      const original = '42'
      const baseUnits = decimalToBaseUnits(original, 0)
      const formatted = formatBaseUnits(baseUnits, 0)
      expect(formatted).toBe(original)
    })

    it('handles very large numbers in round-trip', () => {
      const original = '123456789012345678901234567890.123456789012345678'
      const baseUnits = decimalToBaseUnits(original, 18)
      const formatted = formatBaseUnits(baseUnits, 18)
      expect(formatted).toBe(original)
    })
  })
})
