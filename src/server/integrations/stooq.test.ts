import { describe, expect, it } from 'vitest'

import { parseStooqDailyCsv } from './stooq'

describe('stooq', () => {
  it('parses daily CSV closes', () => {
    const csv = [
      'Date,Open,High,Low,Close,Volume',
      '2024-01-01,1,2,0.5,1.5,100',
      '2024-01-02,1,2,0.5,1.6,100',
    ].join('\n')

    const bars = parseStooqDailyCsv(csv)
    expect(bars).toHaveLength(2)
    expect(bars[0]?.t.toISOString().slice(0, 10)).toBe('2024-01-01')
    expect(bars[0]?.close).toBe(1.5)
    expect(bars[1]?.t.toISOString().slice(0, 10)).toBe('2024-01-02')
    expect(bars[1]?.close).toBe(1.6)
  })
})

