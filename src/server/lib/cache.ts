type CacheEntry<T> = {
  expiresAt: number
  value: T
}

const cache = new Map<string, CacheEntry<unknown>>()
const inFlight = new Map<string, Promise<unknown>>()

export function clearCacheForTests() {
  cache.clear()
  inFlight.clear()
}

export async function getOrSetCache<T>(args: {
  key: string
  ttlMs: number
  factory: () => Promise<T>
}): Promise<T> {
  const now = Date.now()
  const existing = cache.get(args.key) as CacheEntry<T> | undefined
  if (existing && existing.expiresAt > now) {
    return existing.value
  }

  const existingPromise = inFlight.get(args.key) as Promise<T> | undefined
  if (existingPromise) return await existingPromise

  const promise = (async () => {
    try {
      const value = await args.factory()
      cache.set(args.key, { value, expiresAt: now + args.ttlMs })
      return value
    } finally {
      inFlight.delete(args.key)
    }
  })()

  inFlight.set(args.key, promise)
  return await promise
}

