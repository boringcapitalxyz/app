import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { solverRelayRpcHandler } from './api.solver_relay.rpc'
import { resetServerEnvForTests } from '@/server/env'

const { getOneClickTokenListMock } = vi.hoisted(() => ({
  getOneClickTokenListMock: vi.fn(),
}))

vi.mock('@/server/services/oneclickTokens', () => ({
  getOneClickTokenList: getOneClickTokenListMock,
}))

const ORIGINAL_ENV = {
  APP_PUBLIC_BASE_URL: process.env.APP_PUBLIC_BASE_URL,
  ONECLICK_API_KEY: process.env.ONECLICK_API_KEY,
  SOLVER_RELAY_API_KEY: process.env.SOLVER_RELAY_API_KEY,
  SOLVER_RELAY_BASE_URL: process.env.SOLVER_RELAY_BASE_URL,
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

beforeEach(() => {
  process.env.SOLVER_RELAY_BASE_URL =
    'https://upstream.example/api/solver_relay/'
  process.env.SOLVER_RELAY_API_KEY = 'solver-api-key'
  resetServerEnvForTests()
  getOneClickTokenListMock.mockResolvedValue([
    {
      assetId: 'nep141:xrp.omft.near',
      decimals: 6,
      blockchain: 'xrp',
      symbol: 'XRP',
      price: 2,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      assetId: 'nep141:wrap.near',
      decimals: 24,
      blockchain: 'near',
      symbol: 'wNEAR',
      price: 3,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
    },
  ])
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  getOneClickTokenListMock.mockReset()
  restoreEnv()
  resetServerEnvForTests()
})

describe('api.solver_relay.rpc', () => {
  it('rejects quote requests above fee cap before proxying upstream', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const request = new Request(
      'http://localhost/api/solver_relay/rpc?method=quote',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          method: 'quote',
          params: [
            {
              defuse_asset_identifier_in: 'nep141:xrp.omft.near',
              defuse_asset_identifier_out: 'nep141:wrap.near',
              exact_amount_in: '2550001',
            },
          ],
        }),
      },
    )

    const response = await solverRelayRpcHandler({ request })
    const body = await response.json()

    expect(response.status).toBe(400)
    expect(response.headers.get('x-request-id')).toBeTruthy()
    expect(body).toMatchObject({
      error: {
        message: 'Invalid JSON-RPC request.',
        data: {
          appError: {
            machine: {
              domain: 'TRANSPORT',
              reason: 'JSON_RPC_REQUEST_INVALID',
            },
          },
        },
      },
    })
    expect(JSON.stringify(body)).not.toContain('solver-api-key')
    expect(JSON.stringify(body)).not.toContain('https://upstream.example')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('proxies valid quote requests to configured upstream rpc endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ jsonrpc: '2.0', result: { ok: true } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const request = new Request('http://localhost/api/solver_relay/rpc', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        method: 'quote',
        params: [
          {
            defuse_asset_identifier_in: 'nep141:xrp.omft.near',
            defuse_asset_identifier_out: 'nep141:wrap.near',
            exact_amount_in: '2500000',
          },
        ],
      }),
    })

    const response = await solverRelayRpcHandler({ request })

    expect(response.status).toBe(200)
    expect(await response.text()).toContain('"ok":true')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const [upstreamUrl, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(upstreamUrl).toBe(
      'https://upstream.example/api/solver_relay/rpc?method=quote',
    )
    expect(init.method).toBe('POST')

    const headers = init.headers as Headers
    expect(headers.get('authorization')).toBe('Bearer solver-api-key')
  })
})
