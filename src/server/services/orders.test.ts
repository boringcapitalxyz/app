import { describe, expect, it } from 'vitest'

import { aggregateOrderStatus, allocateByWeightBps } from './orders'
import type { OrderStatus } from '@/shared/domain/types'

describe('allocateByWeightBps', () => {
  describe('equal weights distribution', () => {
    it('distributes evenly with two equal weights', () => {
      const result = allocateByWeightBps(1000n, [5000, 5000])
      expect(result).toEqual([500n, 500n])
      expect(result.reduce((a, b) => a + b, 0n)).toBe(1000n)
    })

    it('distributes evenly with four equal weights', () => {
      const result = allocateByWeightBps(10000n, [2500, 2500, 2500, 2500])
      expect(result).toEqual([2500n, 2500n, 2500n, 2500n])
      expect(result.reduce((a, b) => a + b, 0n)).toBe(10000n)
    })

    it('distributes evenly with ten equal weights', () => {
      const result = allocateByWeightBps(
        10000n,
        [1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000],
      )
      expect(result).toEqual([
        1000n,
        1000n,
        1000n,
        1000n,
        1000n,
        1000n,
        1000n,
        1000n,
        1000n,
        1000n,
      ])
      expect(result.reduce((a, b) => a + b, 0n)).toBe(10000n)
    })
  })

  describe('unequal weights distribution', () => {
    it('distributes according to 70/30 weights', () => {
      const result = allocateByWeightBps(10000n, [7000, 3000])
      expect(result).toEqual([7000n, 3000n])
      expect(result.reduce((a, b) => a + b, 0n)).toBe(10000n)
    })

    it('distributes according to 50/30/20 weights', () => {
      const result = allocateByWeightBps(10000n, [5000, 3000, 2000])
      expect(result).toEqual([5000n, 3000n, 2000n])
      expect(result.reduce((a, b) => a + b, 0n)).toBe(10000n)
    })

    it('distributes with non-standard weights', () => {
      const result = allocateByWeightBps(1000n, [6000, 2500, 1500])
      expect(result).toEqual([600n, 250n, 150n])
      expect(result.reduce((a, b) => a + b, 0n)).toBe(1000n)
    })
  })

  describe('remainder handling', () => {
    it('assigns remainder to first allocation when division is uneven', () => {
      // 100 / 3 = 33.33... each, so 33 + 33 + 33 = 99, remainder 1
      const result = allocateByWeightBps(100n, [3333, 3333, 3334])
      const sum = result.reduce((a, b) => a + b, 0n)
      expect(sum).toBe(100n) // Total must equal input
    })

    it('handles remainder when weights do not divide evenly', () => {
      // 1000 * 3333 / 10000 = 333.3 -> 333 (floored)
      // 1000 * 3333 / 10000 = 333.3 -> 333 (floored)
      // 1000 * 3334 / 10000 = 333.4 -> 333 (floored)
      // Total allocated: 999, remainder: 1
      const result = allocateByWeightBps(1000n, [3333, 3333, 3334])
      expect(result.reduce((a, b) => a + b, 0n)).toBe(1000n)
      // First allocation gets the remainder
      expect(result[0]).toBe(334n)
    })

    it('handles larger remainders correctly', () => {
      // With 7 items and 1428 bps each (9996 total), 4 bps missing
      // Each gets floor(100 * 1428 / 10000) = 14
      // Total: 14 * 7 = 98, remainder: 2
      const result = allocateByWeightBps(
        100n,
        [1428, 1428, 1428, 1428, 1428, 1428, 1432],
      )
      expect(result.reduce((a, b) => a + b, 0n)).toBe(100n)
    })

    it('ensures total equals sum of allocations with odd numbers', () => {
      const total = 999n
      const weights = [2000, 3000, 5000]
      const result = allocateByWeightBps(total, weights)
      expect(result.reduce((a, b) => a + b, 0n)).toBe(total)
    })
  })

  describe('edge cases', () => {
    it('handles 0 total amount', () => {
      const result = allocateByWeightBps(0n, [5000, 3000, 2000])
      expect(result).toEqual([0n, 0n, 0n])
      expect(result.reduce((a, b) => a + b, 0n)).toBe(0n)
    })

    it('handles single weight of 10000 bps (100%)', () => {
      const result = allocateByWeightBps(12345n, [10000])
      expect(result).toEqual([12345n])
      expect(result.reduce((a, b) => a + b, 0n)).toBe(12345n)
    })

    it('handles all weight to one item with multiple entries', () => {
      const result = allocateByWeightBps(1000n, [10000, 0, 0])
      expect(result).toEqual([1000n, 0n, 0n])
      expect(result.reduce((a, b) => a + b, 0n)).toBe(1000n)
    })

    it('handles empty weights array', () => {
      const result = allocateByWeightBps(1000n, [])
      expect(result).toEqual([])
    })

    it('handles very small weights', () => {
      // 1000 * 1 / 10000 = 0.1 -> 0
      const result = allocateByWeightBps(1000n, [1, 9999])
      expect(result[1]).toBe(999n)
      // First gets remainder to make total correct
      expect(result.reduce((a, b) => a + b, 0n)).toBe(1000n)
    })

    it('handles 1n total with multiple weights', () => {
      const result = allocateByWeightBps(1n, [5000, 5000])
      // 1 * 5000 / 10000 = 0 for each
      // Remainder of 1 goes to first
      expect(result).toEqual([1n, 0n])
      expect(result.reduce((a, b) => a + b, 0n)).toBe(1n)
    })
  })

  describe('large bigint values', () => {
    it('handles large bigint total (18 decimals worth)', () => {
      const total = 1_000_000_000_000_000_000n // 1e18
      const result = allocateByWeightBps(total, [7000, 3000])
      expect(result[0]).toBe(700_000_000_000_000_000n)
      expect(result[1]).toBe(300_000_000_000_000_000n)
      expect(result.reduce((a, b) => a + b, 0n)).toBe(total)
    })

    it('handles very large bigint with remainder', () => {
      const total = 1_000_000_000_000_000_001n // 1e18 + 1
      const result = allocateByWeightBps(total, [5000, 5000])
      expect(result.reduce((a, b) => a + b, 0n)).toBe(total)
    })

    it('handles maximum safe integer equivalent as bigint', () => {
      const total = 9007199254740991n // Number.MAX_SAFE_INTEGER
      const result = allocateByWeightBps(total, [3333, 3333, 3334])
      expect(result.reduce((a, b) => a + b, 0n)).toBe(total)
    })

    it('handles bigint larger than MAX_SAFE_INTEGER', () => {
      const total = 999_999_999_999_999_999_999n // Much larger than MAX_SAFE_INTEGER
      const result = allocateByWeightBps(total, [2500, 2500, 2500, 2500])
      expect(result.reduce((a, b) => a + b, 0n)).toBe(total)
    })
  })
})

describe('aggregateOrderStatus', () => {
  describe('single status cases', () => {
    it('returns FAILED for single FAILED status', () => {
      expect(aggregateOrderStatus(['FAILED'])).toBe('FAILED')
    })

    it('returns REFUNDED for single REFUNDED status', () => {
      expect(aggregateOrderStatus(['REFUNDED'])).toBe('REFUNDED')
    })

    it('returns INCOMPLETE_DEPOSIT for single INCOMPLETE_DEPOSIT status', () => {
      expect(aggregateOrderStatus(['INCOMPLETE_DEPOSIT'])).toBe(
        'INCOMPLETE_DEPOSIT',
      )
    })

    it('returns SUCCESS for single SUCCESS status', () => {
      expect(aggregateOrderStatus(['SUCCESS'])).toBe('SUCCESS')
    })

    it('returns PROCESSING for single PROCESSING status', () => {
      expect(aggregateOrderStatus(['PROCESSING'])).toBe('PROCESSING')
    })

    it('returns KNOWN_DEPOSIT_TX for single KNOWN_DEPOSIT_TX status', () => {
      expect(aggregateOrderStatus(['KNOWN_DEPOSIT_TX'])).toBe(
        'KNOWN_DEPOSIT_TX',
      )
    })

    it('returns PENDING_DEPOSIT for single PENDING_DEPOSIT status', () => {
      expect(aggregateOrderStatus(['PENDING_DEPOSIT'])).toBe('PENDING_DEPOSIT')
    })
  })

  describe('all SUCCESS case', () => {
    it('returns SUCCESS when all statuses are SUCCESS', () => {
      expect(aggregateOrderStatus(['SUCCESS', 'SUCCESS'])).toBe('SUCCESS')
    })

    it('returns SUCCESS with multiple SUCCESS statuses', () => {
      expect(
        aggregateOrderStatus(['SUCCESS', 'SUCCESS', 'SUCCESS', 'SUCCESS']),
      ).toBe('SUCCESS')
    })
  })

  describe('priority: FAILED > REFUNDED > INCOMPLETE_DEPOSIT', () => {
    it('returns FAILED when FAILED is present with other statuses', () => {
      const statuses: Array<OrderStatus> = ['SUCCESS', 'FAILED', 'PROCESSING']
      expect(aggregateOrderStatus(statuses)).toBe('FAILED')
    })

    it('returns FAILED when FAILED and REFUNDED are both present', () => {
      const statuses: Array<OrderStatus> = ['REFUNDED', 'FAILED']
      expect(aggregateOrderStatus(statuses)).toBe('FAILED')
    })

    it('returns REFUNDED when REFUNDED is present without FAILED', () => {
      const statuses: Array<OrderStatus> = ['SUCCESS', 'REFUNDED', 'PROCESSING']
      expect(aggregateOrderStatus(statuses)).toBe('REFUNDED')
    })

    it('returns INCOMPLETE_DEPOSIT when present without FAILED or REFUNDED', () => {
      const statuses: Array<OrderStatus> = [
        'SUCCESS',
        'INCOMPLETE_DEPOSIT',
        'PROCESSING',
      ]
      expect(aggregateOrderStatus(statuses)).toBe('INCOMPLETE_DEPOSIT')
    })
  })

  describe('priority: SUCCESS > PROCESSING > KNOWN_DEPOSIT_TX > PENDING_DEPOSIT', () => {
    it('returns PROCESSING when mixed with SUCCESS', () => {
      const statuses: Array<OrderStatus> = ['SUCCESS', 'PROCESSING']
      expect(aggregateOrderStatus(statuses)).toBe('PROCESSING')
    })

    it('returns PROCESSING when mixed with KNOWN_DEPOSIT_TX', () => {
      const statuses: Array<OrderStatus> = ['KNOWN_DEPOSIT_TX', 'PROCESSING']
      expect(aggregateOrderStatus(statuses)).toBe('PROCESSING')
    })

    it('returns KNOWN_DEPOSIT_TX when mixed with SUCCESS and PENDING_DEPOSIT', () => {
      const statuses: Array<OrderStatus> = [
        'SUCCESS',
        'KNOWN_DEPOSIT_TX',
        'PENDING_DEPOSIT',
      ]
      expect(aggregateOrderStatus(statuses)).toBe('KNOWN_DEPOSIT_TX')
    })

    it('returns PENDING_DEPOSIT when mixed with only SUCCESS', () => {
      const statuses: Array<OrderStatus> = ['SUCCESS', 'PENDING_DEPOSIT']
      expect(aggregateOrderStatus(statuses)).toBe('PENDING_DEPOSIT')
    })
  })

  describe('empty array handling', () => {
    it('returns PENDING_DEPOSIT for empty array', () => {
      expect(aggregateOrderStatus([])).toBe('PENDING_DEPOSIT')
    })
  })

  describe('complex mixed scenarios', () => {
    it('returns FAILED with all status types present', () => {
      const statuses: Array<OrderStatus> = [
        'PENDING_DEPOSIT',
        'KNOWN_DEPOSIT_TX',
        'PROCESSING',
        'SUCCESS',
        'INCOMPLETE_DEPOSIT',
        'REFUNDED',
        'FAILED',
      ]
      expect(aggregateOrderStatus(statuses)).toBe('FAILED')
    })

    it('returns REFUNDED with all except FAILED', () => {
      const statuses: Array<OrderStatus> = [
        'PENDING_DEPOSIT',
        'KNOWN_DEPOSIT_TX',
        'PROCESSING',
        'SUCCESS',
        'INCOMPLETE_DEPOSIT',
        'REFUNDED',
      ]
      expect(aggregateOrderStatus(statuses)).toBe('REFUNDED')
    })

    it('returns INCOMPLETE_DEPOSIT with processing statuses', () => {
      const statuses: Array<OrderStatus> = [
        'PENDING_DEPOSIT',
        'KNOWN_DEPOSIT_TX',
        'PROCESSING',
        'SUCCESS',
        'INCOMPLETE_DEPOSIT',
      ]
      expect(aggregateOrderStatus(statuses)).toBe('INCOMPLETE_DEPOSIT')
    })

    it('handles many SUCCESS with one PROCESSING', () => {
      const statuses: Array<OrderStatus> = [
        'SUCCESS',
        'SUCCESS',
        'SUCCESS',
        'SUCCESS',
        'PROCESSING',
      ]
      expect(aggregateOrderStatus(statuses)).toBe('PROCESSING')
    })

    it('handles realistic multi-leg order in progress', () => {
      const statuses: Array<OrderStatus> = [
        'SUCCESS',
        'PROCESSING',
        'PENDING_DEPOSIT',
      ]
      expect(aggregateOrderStatus(statuses)).toBe('PROCESSING')
    })
  })
})
