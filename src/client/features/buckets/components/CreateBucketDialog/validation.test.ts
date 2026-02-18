import { describe, expect, it } from 'vitest'

import {
  MAX_BUCKET_COMPONENTS,
  assertCanSubmitCreateBucket,
  getComponentsValidationError,
  slugifyBucketId,
} from './validation'

import type { Bucket } from '@/shared/domain/types'

function component(
  input: Bucket['components'][number],
): Bucket['components'][number] {
  return input
}

describe('CreateBucketDialog validation', () => {
  it('slugifies bucket ids from names', () => {
    expect(slugifyBucketId('  My Bucket v2  ')).toBe('my-bucket-v2')
    expect(slugifyBucketId('!!!')).toBe('')
  })

  it('returns validation errors for invalid component allocations', () => {
    expect(getComponentsValidationError([])).toBe(
      'Add at least 1 component token.',
    )

    const tooManyComponents = Array.from(
      { length: MAX_BUCKET_COMPONENTS + 1 },
      (_, idx) => component({ assetId: `t:${idx}`, weightBps: 1 }),
    )
    expect(getComponentsValidationError(tooManyComponents)).toBe(
      'Too many components (max 32).',
    )

    expect(
      getComponentsValidationError([
        component({ assetId: 'near:usdc', weightBps: 5000 }),
        component({ assetId: 'near:usdt', weightBps: 4000 }),
      ]),
    ).toBe('Weights must sum to 100%.')

    expect(
      getComponentsValidationError([
        component({ assetId: 'near:usdc', weightBps: 5000 }),
        component({ assetId: 'near:usdc', weightBps: 5000 }),
      ]),
    ).toBe('Duplicate component token.')
  })

  it('builds submission payload for valid input', () => {
    const submission = assertCanSubmitCreateBucket({
      components: [
        component({ assetId: 'near:usdc', weightBps: 6000 }),
        component({ assetId: 'near:usdt', weightBps: 4000 }),
      ],
      hasSession: true,
      name: 'My Bucket',
    })

    expect(submission).toEqual({
      bucketId: 'my-bucket',
      name: 'My Bucket',
      components: [
        { assetId: 'near:usdc', weightBps: 6000 },
        { assetId: 'near:usdt', weightBps: 4000 },
      ],
    })
  })

  it('throws for invalid submission preconditions', () => {
    expect(() =>
      assertCanSubmitCreateBucket({
        components: [component({ assetId: 'near:usdc', weightBps: 10_000 })],
        hasSession: false,
        name: 'Bucket',
      }),
    ).toThrow('Login required to create a bucket.')

    expect(() =>
      assertCanSubmitCreateBucket({
        components: [component({ assetId: 'near:usdc', weightBps: 10_000 })],
        hasSession: true,
        name: '   ',
      }),
    ).toThrow('Invalid bucket name (cannot derive id).')
  })
})
