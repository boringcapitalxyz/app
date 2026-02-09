import { describe, expect, it } from 'vitest'

import { parseStooqDailyCsv } from './stooq'
import { formatUtcYMD } from '@/shared/format'

describe('stooq', () => {
  it('parses daily CSV closes', () => {
    const csv = [
      'Date,Open,High,Low,Close,Volume',
      '2024-01-01,1,2,0.5,1.5,100',
      '2024-01-02,1,2,0.5,1.6,100',
    ].join('\n')

    const bars = parseStooqDailyCsv(csv)
    expect(bars).toHaveLength(2)
    expect(formatUtcYMD(bars[0].t)).toBe('2024-01-01')
    expect(bars[0].close).toBe(1.5)
    expect(formatUtcYMD(bars[1].t)).toBe('2024-01-02')
    expect(bars[1].close).toBe(1.6)
  })
})
