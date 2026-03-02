import { describe, expect, it } from 'vitest'

import {
  formatTokenAmountParts,
  formatTokenAmountText,
} from './formatTokenAmount'

describe('formatTokenAmountText', () => {
  it('formats compact millions with totalLength digits', () => {
    expect(formatTokenAmountText('11231440.15123', { totalLength: 5 })).toBe(
      '11.231M',
    )
  })

  it('formats sub-unit values with totalLength significant digits', () => {
    expect(formatTokenAmountText('0.12315231289', { totalLength: 5 })).toBe(
      '0.12315',
    )
  })

  it('formats tiny values with subscripted leading-zero count', () => {
    expect(formatTokenAmountText('0.0000000123151', { totalLength: 5 })).toBe(
      '0.0₇12315',
    )
  })

  it('starts compact formatting at 1000', () => {
    expect(formatTokenAmountText('999', { totalLength: 5 })).toBe('999')
    expect(formatTokenAmountText('1000', { totalLength: 5 })).toBe('1K')
  })

  it('promotes compact suffix on rounding overflow', () => {
    expect(formatTokenAmountText('999999', { totalLength: 5 })).toBe('1M')
  })

  it('handles negatives', () => {
    expect(formatTokenAmountText('-11231440.15123', { totalLength: 5 })).toBe(
      '-11.231M',
    )
  })

  it('uses tiny notation at leadingZeros === totalLength', () => {
    expect(formatTokenAmountText('0.00000123151', { totalLength: 5 })).toBe(
      '0.0₅12315',
    )
  })

  it('preserves non-numeric strings', () => {
    expect(formatTokenAmountText('ALL', { totalLength: 5 })).toBe('ALL')
  })

  it('returns fallback for invalid values', () => {
    expect(formatTokenAmountText(undefined)).toBe('—')
    expect(formatTokenAmountText(Number.NaN, { fallback: '-' })).toBe('-')
  })
})

describe('formatTokenAmountParts', () => {
  it('returns tiny parts for tiny values', () => {
    expect(
      formatTokenAmountParts('0.0000000123151', { totalLength: 5 }),
    ).toEqual({
      kind: 'tiny',
      sign: '',
      main: '0.0',
      leadingZeroCount: 7,
      significantDigits: '12315',
      text: '0.0₇12315',
    })
  })
})
