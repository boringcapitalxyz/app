import { describe, expect, it } from 'vitest'

import {
  MAX_BASKET_COMPONENTS,
  assertCanSubmitCreateBasket,
  getComponentsValidationError,
  slugifyBasketId,
} from './validation'

import type { Basket } from '@/shared/domain/types'

function component(
  input: Basket['components'][number],
): Basket['components'][number] {
  return input
}

describe('CreateBasketDialog validation', () => {
  it('slugifies basket ids from names', () => {
    expect(slugifyBasketId('  My Bucket v2  ')).toBe('my-bucket-v2')
    expect(slugifyBasketId('!!!')).toBe('')
  })

  it('returns validation errors for invalid component allocations', () => {
    expect(getComponentsValidationError([])).toBe(
      'Add at least 1 component token.',
    )

    const tooManyComponents = Array.from(
      { length: MAX_BASKET_COMPONENTS + 1 },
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
    const submission = assertCanSubmitCreateBasket({
      components: [
        component({ assetId: 'near:usdc', weightBps: 6000 }),
        component({ assetId: 'near:usdt', weightBps: 4000 }),
      ],
      hasSession: true,
      name: 'My Basket',
    })

    expect(submission).toEqual({
      basketId: 'my-basket',
      name: 'My Basket',
      components: [
        { assetId: 'near:usdc', weightBps: 6000 },
        { assetId: 'near:usdt', weightBps: 4000 },
      ],
    })
  })

  it('throws for invalid submission preconditions', () => {
    expect(() =>
      assertCanSubmitCreateBasket({
        components: [component({ assetId: 'near:usdc', weightBps: 10_000 })],
        hasSession: false,
        name: 'Basket',
      }),
    ).toThrow('Login required to create a bucket.')

    expect(() =>
      assertCanSubmitCreateBasket({
        components: [component({ assetId: 'near:usdc', weightBps: 10_000 })],
        hasSession: true,
        name: '   ',
      }),
    ).toThrow('Invalid bucket name (cannot derive id).')
  })
})
