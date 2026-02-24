import { describe, expect, it } from 'vitest'

import { formatTokenUsdPrice } from './formatTokenUsdPrice'

describe('formatTokenUsdPrice', () => {
  it('uses 2 decimals for prices >= 1', () => {
    expect(formatTokenUsdPrice(1234.567)).toBe('$1,234.57')
  })

  it('uses 4 decimals for prices between 0.01 and 1', () => {
    expect(formatTokenUsdPrice(0.123456)).toBe('$0.1235')
  })

  it('uses 6 decimals for prices below 0.01', () => {
    expect(formatTokenUsdPrice(0.000123456)).toBe('$0.000123')
  })

  it('returns fallback for invalid inputs', () => {
    expect(formatTokenUsdPrice(undefined)).toBe('-')
    expect(formatTokenUsdPrice(null)).toBe('-')
    expect(formatTokenUsdPrice(0)).toBe('-')
  })
})
