import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearCacheForTests, getOrSetCache } from './cache'

describe('cache', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    clearCacheForTests()
  })

  afterEach(() => {
    vi.useRealTimers()
    clearCacheForTests()
  })

  describe('getOrSetCache', () => {
    it('calls factory on cache miss and caches the result', async () => {
      const factory = vi.fn().mockResolvedValue('hello')

      const result = await getOrSetCache({
        key: 'test-key',
        ttlMs: 1000,
        factory,
      })

      expect(result).toBe('hello')
      expect(factory).toHaveBeenCalledTimes(1)
    })

    it('returns cached value on cache hit without calling factory', async () => {
      const factory = vi.fn().mockResolvedValue('cached-value')

      // First call - cache miss
      const result1 = await getOrSetCache({
        key: 'test-key',
        ttlMs: 1000,
        factory,
      })

      // Second call - cache hit
      const result2 = await getOrSetCache({
        key: 'test-key',
        ttlMs: 1000,
        factory,
      })

      expect(result1).toBe('cached-value')
      expect(result2).toBe('cached-value')
      expect(factory).toHaveBeenCalledTimes(1)
    })

    it('calls factory again after TTL expires', async () => {
      let callCount = 0
      const factory = vi.fn().mockImplementation(() => {
        callCount++
        return Promise.resolve(`value-${callCount}`)
      })

      // First call
      const result1 = await getOrSetCache({
        key: 'test-key',
        ttlMs: 1000,
        factory,
      })
      expect(result1).toBe('value-1')
      expect(factory).toHaveBeenCalledTimes(1)

      // Advance time but not past TTL
      vi.advanceTimersByTime(500)

      // Second call - should still be cached
      const result2 = await getOrSetCache({
        key: 'test-key',
        ttlMs: 1000,
        factory,
      })
      expect(result2).toBe('value-1')
      expect(factory).toHaveBeenCalledTimes(1)

      // Advance time past TTL
      vi.advanceTimersByTime(501)

      // Third call - cache expired, factory called again
      const result3 = await getOrSetCache({
        key: 'test-key',
        ttlMs: 1000,
        factory,
      })
      expect(result3).toBe('value-2')
      expect(factory).toHaveBeenCalledTimes(2)
    })

    it('deduplicates concurrent requests for the same key', async () => {
      let resolveFactory: (value: string) => void
      const factoryPromise = new Promise<string>((resolve) => {
        resolveFactory = resolve
      })
      const factory = vi.fn().mockReturnValue(factoryPromise)

      // Start multiple concurrent requests
      const promise1 = getOrSetCache({
        key: 'test-key',
        ttlMs: 1000,
        factory,
      })
      const promise2 = getOrSetCache({
        key: 'test-key',
        ttlMs: 1000,
        factory,
      })
      const promise3 = getOrSetCache({
        key: 'test-key',
        ttlMs: 1000,
        factory,
      })

      // Factory should only be called once
      expect(factory).toHaveBeenCalledTimes(1)

      // Resolve the factory
      resolveFactory!('concurrent-result')

      // All promises should resolve to the same value
      const [result1, result2, result3] = await Promise.all([
        promise1,
        promise2,
        promise3,
      ])

      expect(result1).toBe('concurrent-result')
      expect(result2).toBe('concurrent-result')
      expect(result3).toBe('concurrent-result')
      expect(factory).toHaveBeenCalledTimes(1)
    })

    it('propagates factory errors to all concurrent callers', async () => {
      let rejectFactory: (error: Error) => void
      const factoryPromise = new Promise<string>((_, reject) => {
        rejectFactory = reject
      })
      const factory = vi.fn().mockReturnValue(factoryPromise)

      // Start concurrent requests
      const promise1 = getOrSetCache({
        key: 'test-key',
        ttlMs: 1000,
        factory,
      })
      const promise2 = getOrSetCache({
        key: 'test-key',
        ttlMs: 1000,
        factory,
      })

      // Reject the factory
      rejectFactory!(new Error('Factory failed'))

      // Both promises should reject with the same error
      await expect(promise1).rejects.toThrow('Factory failed')
      await expect(promise2).rejects.toThrow('Factory failed')
      expect(factory).toHaveBeenCalledTimes(1)
    })

    it('allows retry after factory error', async () => {
      const factory = vi
        .fn()
        .mockRejectedValueOnce(new Error('First call failed'))
        .mockResolvedValueOnce('success')

      // First call fails
      await expect(
        getOrSetCache({
          key: 'test-key',
          ttlMs: 1000,
          factory,
        }),
      ).rejects.toThrow('First call failed')

      // Second call succeeds (in-flight should be cleared after error)
      const result = await getOrSetCache({
        key: 'test-key',
        ttlMs: 1000,
        factory,
      })

      expect(result).toBe('success')
      expect(factory).toHaveBeenCalledTimes(2)
    })

    it('caches different values for different keys', async () => {
      const factoryA = vi.fn().mockResolvedValue('value-a')
      const factoryB = vi.fn().mockResolvedValue('value-b')

      const resultA = await getOrSetCache({
        key: 'key-a',
        ttlMs: 1000,
        factory: factoryA,
      })
      const resultB = await getOrSetCache({
        key: 'key-b',
        ttlMs: 1000,
        factory: factoryB,
      })

      expect(resultA).toBe('value-a')
      expect(resultB).toBe('value-b')
      expect(factoryA).toHaveBeenCalledTimes(1)
      expect(factoryB).toHaveBeenCalledTimes(1)

      // Retrieve cached values
      const cachedA = await getOrSetCache({
        key: 'key-a',
        ttlMs: 1000,
        factory: vi.fn().mockResolvedValue('should-not-be-called'),
      })
      const cachedB = await getOrSetCache({
        key: 'key-b',
        ttlMs: 1000,
        factory: vi.fn().mockResolvedValue('should-not-be-called'),
      })

      expect(cachedA).toBe('value-a')
      expect(cachedB).toBe('value-b')
    })

    it('handles different TTLs for different keys', async () => {
      let callCountShort = 0
      let callCountLong = 0

      const factoryShort = vi.fn().mockImplementation(() => {
        callCountShort++
        return Promise.resolve(`short-${callCountShort}`)
      })
      const factoryLong = vi.fn().mockImplementation(() => {
        callCountLong++
        return Promise.resolve(`long-${callCountLong}`)
      })

      // Initial calls
      await getOrSetCache({ key: 'short', ttlMs: 100, factory: factoryShort })
      await getOrSetCache({ key: 'long', ttlMs: 1000, factory: factoryLong })

      expect(factoryShort).toHaveBeenCalledTimes(1)
      expect(factoryLong).toHaveBeenCalledTimes(1)

      // Advance past short TTL but not long TTL
      vi.advanceTimersByTime(101)

      // Short key should expire, long key should still be cached
      const shortResult = await getOrSetCache({
        key: 'short',
        ttlMs: 100,
        factory: factoryShort,
      })
      const longResult = await getOrSetCache({
        key: 'long',
        ttlMs: 1000,
        factory: factoryLong,
      })

      expect(shortResult).toBe('short-2')
      expect(longResult).toBe('long-1')
      expect(factoryShort).toHaveBeenCalledTimes(2)
      expect(factoryLong).toHaveBeenCalledTimes(1)
    })

    it('preserves type through generic parameter', async () => {
      interface TestType {
        id: number
        name: string
      }

      const factory = vi
        .fn()
        .mockResolvedValue({ id: 1, name: 'test' } as TestType)

      const result = await getOrSetCache<TestType>({
        key: 'typed-key',
        ttlMs: 1000,
        factory,
      })

      // TypeScript should know result is TestType
      expect(result.id).toBe(1)
      expect(result.name).toBe('test')
    })

    it('clears in-flight promise after successful completion', async () => {
      const factory = vi.fn().mockResolvedValue('first')

      // First call
      await getOrSetCache({ key: 'test-key', ttlMs: 1000, factory })
      expect(factory).toHaveBeenCalledTimes(1)

      // Expire the cache
      vi.advanceTimersByTime(1001)

      // New factory for second call
      const factory2 = vi.fn().mockResolvedValue('second')

      // This should call the new factory (not reuse any in-flight promise)
      const result = await getOrSetCache({
        key: 'test-key',
        ttlMs: 1000,
        factory: factory2,
      })

      expect(result).toBe('second')
      expect(factory2).toHaveBeenCalledTimes(1)
    })
  })

  describe('clearCacheForTests', () => {
    it('clears all cached values', async () => {
      const factory = vi
        .fn()
        .mockResolvedValueOnce('first')
        .mockResolvedValueOnce('second')

      // Cache a value
      const result1 = await getOrSetCache({
        key: 'test-key',
        ttlMs: 10000,
        factory,
      })
      expect(result1).toBe('first')

      // Clear the cache
      clearCacheForTests()

      // Factory should be called again
      const result2 = await getOrSetCache({
        key: 'test-key',
        ttlMs: 10000,
        factory,
      })
      expect(result2).toBe('second')
      expect(factory).toHaveBeenCalledTimes(2)
    })

    it('clears in-flight promises', async () => {
      let resolveFactory: (value: string) => void
      const factoryPromise = new Promise<string>((resolve) => {
        resolveFactory = resolve
      })
      const factory1 = vi.fn().mockReturnValue(factoryPromise)

      // Start a request but don't resolve it
      const promise1 = getOrSetCache({
        key: 'test-key',
        ttlMs: 1000,
        factory: factory1,
      })

      // Clear while in-flight
      clearCacheForTests()

      // New request should call new factory
      const factory2 = vi.fn().mockResolvedValue('new-value')
      const promise2 = getOrSetCache({
        key: 'test-key',
        ttlMs: 1000,
        factory: factory2,
      })

      // Resolve original factory
      resolveFactory!('old-value')

      const [result1, result2] = await Promise.all([promise1, promise2])

      expect(result1).toBe('old-value')
      expect(result2).toBe('new-value')
      expect(factory1).toHaveBeenCalledTimes(1)
      expect(factory2).toHaveBeenCalledTimes(1)
    })
  })
})
