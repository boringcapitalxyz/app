import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  resetSolanaRpcBalanceCacheForTests,
  solanaRpcHandler,
} from './api.solana-rpc'
import { resetServerEnvForTests } from '@/server/env'

const ORIGINAL_ENV = {
  APP_PUBLIC_BASE_URL: process.env.APP_PUBLIC_BASE_URL,
  SOLANA_RPC_ENDPOINT: process.env.SOLANA_RPC_ENDPOINT,
}

function restoreEnv(): void {
  const entries = Object.entries(ORIGINAL_ENV) as Array<
    [keyof typeof ORIGINAL_ENV, string | undefined]
  >
  for (const [key, value] of entries) {
    if (value === undefined) {
      delete process.env[key]
    } else {
      process.env[key] = value
    }
  }
}

function makeBalanceRequest(body?: string): Request {
  return new Request('http://localhost/api/solana-rpc', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body:
      body ??
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getBalance',
        params: ['wallet-address'],
      }),
  })
}

beforeEach(() => {
  process.env.SOLANA_RPC_ENDPOINT = 'https://solana.example'
  resetServerEnvForTests()
  resetSolanaRpcBalanceCacheForTests()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  restoreEnv()
  resetSolanaRpcBalanceCacheForTests()
  resetServerEnvForTests()
})

describe('api.solana-rpc', () => {
  it('includes x-request-id on cache-hit responses', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          result: { value: 123 },
        }),
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
        },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    const firstResponse = await solanaRpcHandler({
      request: makeBalanceRequest(),
    })
    const secondResponse = await solanaRpcHandler({
      request: makeBalanceRequest(),
    })

    expect(firstResponse.status).toBe(200)
    expect(secondResponse.status).toBe(200)
    expect(secondResponse.headers.get('x-request-id')).toBeTruthy()
    expect(secondResponse.headers.get('x-solana-rpc-cache')).toBe('hit')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('includes x-request-id on stale-429 cache responses', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'))

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: { value: 123 },
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            error: { code: -32005, message: 'rate limited' },
          }),
          {
            status: 429,
            headers: {
              'content-type': 'application/json',
              'retry-after': '1',
            },
          },
        ),
      )
    vi.stubGlobal('fetch', fetchMock)

    await solanaRpcHandler({
      request: makeBalanceRequest(),
    })

    vi.setSystemTime(new Date('2026-01-01T00:00:12.001Z'))

    const response = await solanaRpcHandler({
      request: makeBalanceRequest(),
    })

    expect(response.status).toBe(200)
    expect(response.headers.get('x-request-id')).toBeTruthy()
    expect(response.headers.get('x-solana-rpc-cache')).toBe('stale-429')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('keeps invalid json failures structured', async () => {
    const response = await solanaRpcHandler({
      request: makeBalanceRequest('{bad json'),
    })
    const body = await response.json()

    expect(response.status).toBe(400)
    expect(response.headers.get('x-request-id')).toBeTruthy()
    expect(body).toMatchObject({
      error: {
        message: 'Invalid JSON-RPC body.',
        data: {
          appError: {
            machine: {
              domain: 'TRANSPORT',
              reason: 'JSON_RPC_BODY_INVALID',
            },
          },
        },
      },
    })
  })
})
