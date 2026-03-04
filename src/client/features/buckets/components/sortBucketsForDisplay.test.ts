import { describe, expect, it } from 'vitest'

import { sortBucketsForDisplay } from './sortBucketsForDisplay'

import type { Bucket } from '@/shared/domain/types'

function makeBucket(id: string, name: string): Bucket {
  return {
    id,
    name,
    description: `${name} description`,
    riskTag: 'medium',
    benchmarkIds: ['bitcoin'],
    components: [{ assetId: 'nep141:wrap.near', weightBps: 10_000 }],
  }
}

describe('sortBucketsForDisplay', () => {
  it('renders pinned buckets first in fixed order', () => {
    const input = [
      makeBucket('tokenized-communities', 'Tokenized Communities'),
      makeBucket('left-curve', 'Left-curve'),
      makeBucket('most-traded', 'Most-traded'),
      makeBucket('cypherpunk', 'Cypherpunk'),
      makeBucket('trinity-bucket', 'TRINITY'),
      makeBucket('alpha', 'Alpha'),
      makeBucket('zeta', 'Zeta'),
    ]

    const result = sortBucketsForDisplay(input)
    expect(result.map((bucket) => bucket.id)).toEqual([
      'left-curve',
      'most-traded',
      'trinity-bucket',
      'cypherpunk',
      'tokenized-communities',
      'alpha',
      'zeta',
    ])
  })

  it('keeps relative pinned order when some pinned buckets are missing', () => {
    const input = [
      makeBucket('cypherpunk', 'Cypherpunk'),
      makeBucket('zeta', 'Zeta'),
      makeBucket('left-curve', 'Left-curve'),
      makeBucket('beta', 'Beta'),
    ]

    const result = sortBucketsForDisplay(input)
    expect(result.map((bucket) => bucket.id)).toEqual([
      'left-curve',
      'cypherpunk',
      'beta',
      'zeta',
    ])
  })

  it('sorts unknown buckets alphabetically by name with id fallback', () => {
    const input = [
      makeBucket('zeta', 'Zeta'),
      makeBucket('alpha-2', 'Alpha'),
      makeBucket('alpha-1', 'Alpha'),
      makeBucket('beta', 'beta'),
    ]

    const result = sortBucketsForDisplay(input)
    expect(result.map((bucket) => bucket.id)).toEqual([
      'alpha-1',
      'alpha-2',
      'beta',
      'zeta',
    ])
  })

  it('does not mutate the input array', () => {
    const input = [
      makeBucket('zeta', 'Zeta'),
      makeBucket('left-curve', 'Left-curve'),
    ]
    const snapshot = input.map((bucket) => bucket.id)

    const result = sortBucketsForDisplay(input)

    expect(input.map((bucket) => bucket.id)).toEqual(snapshot)
    expect(result.map((bucket) => bucket.id)).toEqual(['left-curve', 'zeta'])
  })
})
