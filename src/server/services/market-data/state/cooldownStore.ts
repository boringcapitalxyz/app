import type { SeriesInterval } from '../domain'

export const COINGECKO_RATE_LIMIT_COOLDOWN_MS = 2 * 60 * 1000

export interface CooldownStore {
  isInCooldown: (key: string, nowMs?: number) => boolean
  setCooldown: (key: string, ttlMs: number, nowMs?: number) => void
  clear: () => void
}

export class InMemoryCooldownStore implements CooldownStore {
  private readonly expiresAtByKey = new Map<string, number>()

  isInCooldown(key: string, nowMs: number = Date.now()): boolean {
    const expiresAt = this.expiresAtByKey.get(key)
    if (!expiresAt) return false
    if (expiresAt <= nowMs) {
      this.expiresAtByKey.delete(key)
      return false
    }
    return true
  }

  setCooldown(key: string, ttlMs: number, nowMs: number = Date.now()): void {
    this.expiresAtByKey.set(key, nowMs + Math.max(1, Math.trunc(ttlMs)))
  }

  clear(): void {
    this.expiresAtByKey.clear()
  }
}

export function coinGeckoCooldownKey(args: {
  scope: 'component' | 'benchmark'
  id: string
  interval: SeriesInterval
}): string {
  return `${args.scope}:${args.id}:${args.interval}`
}
