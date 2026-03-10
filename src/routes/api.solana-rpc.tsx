import { createFileRoute } from '@tanstack/react-router'

import { DEFAULT_SOLANA_RPC_ENDPOINT } from '@/client/env'
import { getServerEnv } from '@/server/env'
import { createAppError } from '@/server/lib/errors/appError'
import { toHttpErrorResponse } from '@/server/lib/errors/toHttpResponse'

const BALANCE_METHODS: ReadonlySet<string> = new Set([
  'getBalance',
  'getTokenAccountBalance',
  'getTokenAccountsByOwner',
])
const BALANCE_CACHE_TTL_MS = 12_000
const BALANCE_STALE_MAX_AGE_MS = 5 * 60_000
const MAX_RATE_LIMIT_RETRIES = 2
const BASE_RETRY_DELAY_MS = 350
const BALANCE_CACHE_MAX_ENTRIES = 200

type CachedRpcResponse = {
  text: string
  contentType: string
  updatedAt: number
}

const balanceResponseCache = new Map<string, CachedRpcResponse>()

export function resetSolanaRpcBalanceCacheForTests(): void {
  balanceResponseCache.clear()
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function parseRetryAfterMs(value: string | null, fallbackMs: number): number {
  if (!value) return fallbackMs

  const asSeconds = Number(value)
  if (Number.isFinite(asSeconds) && asSeconds >= 0) {
    return Math.min(Math.max(asSeconds * 1_000, fallbackMs), 15_000)
  }

  const asDateMs = Date.parse(value)
  if (!Number.isFinite(asDateMs)) return fallbackMs

  const delay = asDateMs - Date.now()
  if (!Number.isFinite(delay) || delay <= 0) return fallbackMs
  return Math.min(Math.max(delay, fallbackMs), 15_000)
}

function maybeGetBalanceCacheKey(body: string): string | null {
  try {
    const parsed = JSON.parse(body) as { method?: unknown }
    const method = parsed.method
    if (typeof method !== 'string') return null
    if (!BALANCE_METHODS.has(method)) return null
    return body
  } catch {
    return null
  }
}

function hasJsonRpcError(text: string): boolean {
  try {
    const parsed = JSON.parse(text) as { error?: unknown }
    return Boolean(parsed.error)
  } catch {
    return false
  }
}

function setBalanceCache(key: string, entry: CachedRpcResponse): void {
  balanceResponseCache.set(key, entry)

  if (balanceResponseCache.size <= BALANCE_CACHE_MAX_ENTRIES) return

  const oldest = balanceResponseCache.keys().next()
  if (!oldest.done) {
    balanceResponseCache.delete(oldest.value)
  }
}

export async function solanaRpcHandler(args: {
  request: Request
}): Promise<Response> {
  const { request } = args
  const requestId = request.headers.get('x-request-id') ?? crypto.randomUUID()

  if (request.method !== 'POST') {
    return toHttpErrorResponse({
      error: createAppError({
        domain: 'TRANSPORT',
        reason: 'METHOD_NOT_ALLOWED',
      }),
      requestId,
      path: '/api/solana-rpc',
      allow: 'POST',
    })
  }

  const body = await request.text()
  if (!body) {
    return toHttpErrorResponse({
      error: createAppError({
        domain: 'TRANSPORT',
        reason: 'JSON_RPC_BODY_MISSING',
      }),
      requestId,
      path: '/api/solana-rpc',
    })
  }

  try {
    JSON.parse(body)
  } catch {
    return toHttpErrorResponse({
      error: createAppError({
        domain: 'TRANSPORT',
        reason: 'JSON_RPC_BODY_INVALID',
      }),
      requestId,
      path: '/api/solana-rpc',
    })
  }

  const cacheKey = maybeGetBalanceCacheKey(body)
  const cached = cacheKey ? balanceResponseCache.get(cacheKey) : undefined
  const now = Date.now()
  if (cached && now - cached.updatedAt <= BALANCE_CACHE_TTL_MS) {
    return new Response(cached.text, {
      status: 200,
      headers: {
        'content-type': cached.contentType,
        'cache-control': 'no-store',
        'x-request-id': requestId,
        'x-solana-rpc-cache': 'hit',
      },
    })
  }

  const upstream =
    getServerEnv().SOLANA_RPC_ENDPOINT || DEFAULT_SOLANA_RPC_ENDPOINT

  let res: Response | null = null
  let text = ''
  let usedRetry = false

  try {
    for (let attempt = 0; attempt <= MAX_RATE_LIMIT_RETRIES; attempt++) {
      res = await fetch(upstream, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      })
      text = await res.text()

      const isRateLimited = res.status === 429
      if (!isRateLimited) break

      const staleIsUsable =
        cached && now - cached.updatedAt <= BALANCE_STALE_MAX_AGE_MS
      if (staleIsUsable) {
        return new Response(cached.text, {
          status: 200,
          headers: {
            'content-type': cached.contentType,
            'cache-control': 'no-store',
            'x-request-id': requestId,
            'x-solana-rpc-cache': 'stale-429',
          },
        })
      }

      if (attempt >= MAX_RATE_LIMIT_RETRIES) break
      usedRetry = true
      const fallbackDelay = BASE_RETRY_DELAY_MS * (attempt + 1)
      const retryAfterMs = parseRetryAfterMs(
        res.headers.get('retry-after'),
        fallbackDelay,
      )
      await sleep(retryAfterMs)
    }
  } catch (err) {
    return toHttpErrorResponse({
      error: createAppError({
        domain: 'TRANSPORT',
        reason: 'UPSTREAM_UNAVAILABLE',
        cause: err,
      }),
      requestId,
      path: '/api/solana-rpc',
    })
  }

  const final = res
  if (!final) {
    return toHttpErrorResponse({
      error: createAppError({
        domain: 'TRANSPORT',
        reason: 'UPSTREAM_UNAVAILABLE',
      }),
      requestId,
      path: '/api/solana-rpc',
    })
  }

  const contentType = final.headers.get('content-type') || 'application/json'

  if (cacheKey && final.ok && !hasJsonRpcError(text)) {
    setBalanceCache(cacheKey, {
      text,
      contentType,
      updatedAt: Date.now(),
    })
  }

  const retryAfter = final.headers.get('retry-after')
  const responseHeaders: Record<string, string> = {
    'content-type': contentType,
    'cache-control': 'no-store',
    'x-request-id': requestId,
  }
  if (retryAfter) responseHeaders['retry-after'] = retryAfter
  if (usedRetry) responseHeaders['x-solana-rpc-retry'] = '1'

  return new Response(text, {
    status: final.status,
    headers: responseHeaders,
  })
}

export const Route = createFileRoute('/api/solana-rpc')({
  server: {
    handlers: {
      POST: solanaRpcHandler,
    },
  },
})
