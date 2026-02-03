import { describe, expect, it } from 'vitest'

import { clampInt } from './numbers'

describe('clampInt', () => {
  describe('valid integers within range', () => {
    it('returns the value when it is within the range', () => {
      expect(clampInt(5, 0, 10, 99)).toBe(5)
      expect(clampInt(0, 0, 10, 99)).toBe(0)
      expect(clampInt(10, 0, 10, 99)).toBe(10)
    })

    it('works with negative ranges', () => {
      expect(clampInt(-5, -10, -1, 99)).toBe(-5)
      expect(clampInt(-10, -10, -1, 99)).toBe(-10)
      expect(clampInt(-1, -10, -1, 99)).toBe(-1)
    })

    it('works with mixed positive and negative ranges', () => {
      expect(clampInt(0, -5, 5, 99)).toBe(0)
      expect(clampInt(-3, -5, 5, 99)).toBe(-3)
      expect(clampInt(3, -5, 5, 99)).toBe(3)
    })
  })

  describe('clamping to min', () => {
    it('clamps values below min to min', () => {
      expect(clampInt(-1, 0, 10, 99)).toBe(0)
      expect(clampInt(-100, 0, 10, 99)).toBe(0)
      expect(clampInt(-20, -10, -1, 99)).toBe(-10)
    })
  })

  describe('clamping to max', () => {
    it('clamps values above max to max', () => {
      expect(clampInt(11, 0, 10, 99)).toBe(10)
      expect(clampInt(1000, 0, 10, 99)).toBe(10)
      expect(clampInt(0, -10, -1, 99)).toBe(-1)
    })
  })

  describe('non-number values return fallback', () => {
    it('returns fallback for undefined', () => {
      expect(clampInt(undefined, 0, 10, 99)).toBe(99)
    })

    it('returns fallback for null', () => {
      expect(clampInt(null, 0, 10, 99)).toBe(99)
    })

    it('returns fallback for strings', () => {
      expect(clampInt('5', 0, 10, 99)).toBe(99)
      expect(clampInt('', 0, 10, 99)).toBe(99)
      expect(clampInt('abc', 0, 10, 99)).toBe(99)
    })

    it('returns fallback for objects', () => {
      expect(clampInt({}, 0, 10, 99)).toBe(99)
      expect(clampInt({ value: 5 }, 0, 10, 99)).toBe(99)
      expect(clampInt([], 0, 10, 99)).toBe(99)
      expect(clampInt([5], 0, 10, 99)).toBe(99)
    })

    it('returns fallback for booleans', () => {
      expect(clampInt(true, 0, 10, 99)).toBe(99)
      expect(clampInt(false, 0, 10, 99)).toBe(99)
    })

    it('returns fallback for functions', () => {
      expect(clampInt(() => 5, 0, 10, 99)).toBe(99)
    })

    it('returns fallback for symbols', () => {
      expect(clampInt(Symbol('test'), 0, 10, 99)).toBe(99)
    })

    it('returns fallback for bigints', () => {
      expect(clampInt(BigInt(5), 0, 10, 99)).toBe(99)
    })
  })

  describe('non-finite values return fallback', () => {
    it('returns fallback for Infinity', () => {
      expect(clampInt(Infinity, 0, 10, 99)).toBe(99)
    })

    it('returns fallback for -Infinity', () => {
      expect(clampInt(-Infinity, 0, 10, 99)).toBe(99)
    })

    it('returns fallback for NaN', () => {
      expect(clampInt(NaN, 0, 10, 99)).toBe(99)
    })
  })

  describe('float truncation behavior', () => {
    it('truncates positive floats towards zero', () => {
      expect(clampInt(5.9, 0, 10, 99)).toBe(5)
      expect(clampInt(5.1, 0, 10, 99)).toBe(5)
      expect(clampInt(5.5, 0, 10, 99)).toBe(5)
    })

    it('truncates negative floats towards zero', () => {
      expect(clampInt(-5.9, -10, 0, 99)).toBe(-5)
      expect(clampInt(-5.1, -10, 0, 99)).toBe(-5)
      expect(clampInt(-5.5, -10, 0, 99)).toBe(-5)
    })

    it('truncates before clamping', () => {
      // 10.9 truncates to 10, which is within range
      expect(clampInt(10.9, 0, 10, 99)).toBe(10)
      // -0.9 truncates to 0, which is within range [0, 10]
      expect(clampInt(-0.9, 0, 10, 99)).toBe(0)
    })
  })

  describe('edge case: min equals max', () => {
    it('returns that value when input is equal', () => {
      expect(clampInt(5, 5, 5, 99)).toBe(5)
    })

    it('clamps to the single valid value when input differs', () => {
      expect(clampInt(0, 5, 5, 99)).toBe(5)
      expect(clampInt(10, 5, 5, 99)).toBe(5)
    })

    it('works with negative single value', () => {
      expect(clampInt(-5, -5, -5, 99)).toBe(-5)
      expect(clampInt(0, -5, -5, 99)).toBe(-5)
      expect(clampInt(-10, -5, -5, 99)).toBe(-5)
    })
  })

  describe('zero edge cases', () => {
    it('handles zero as input value', () => {
      expect(clampInt(0, -5, 5, 99)).toBe(0)
      expect(clampInt(0, 0, 10, 99)).toBe(0)
      expect(clampInt(0, -10, 0, 99)).toBe(0)
    })

    it('handles zero as min', () => {
      expect(clampInt(-5, 0, 10, 99)).toBe(0)
    })

    it('handles zero as max', () => {
      expect(clampInt(5, -10, 0, 99)).toBe(0)
    })

    it('handles zero as fallback', () => {
      expect(clampInt(undefined, 0, 10, 0)).toBe(0)
      expect(clampInt(NaN, 0, 10, 0)).toBe(0)
    })
  })

  describe('large number edge cases', () => {
    it('handles Number.MAX_SAFE_INTEGER', () => {
      expect(
        clampInt(Number.MAX_SAFE_INTEGER, 0, Number.MAX_SAFE_INTEGER, 99),
      ).toBe(Number.MAX_SAFE_INTEGER)
    })

    it('handles Number.MIN_SAFE_INTEGER', () => {
      expect(
        clampInt(Number.MIN_SAFE_INTEGER, Number.MIN_SAFE_INTEGER, 0, 99),
      ).toBe(Number.MIN_SAFE_INTEGER)
    })
  })
})
