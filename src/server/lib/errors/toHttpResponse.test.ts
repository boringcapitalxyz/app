import { describe, expect, it } from 'vitest'

import { createAppError } from './appError'
import { toHttpErrorResponse, toJsonRpcErrorResponse } from './toHttpResponse'

describe('toHttpResponse adapters', () => {
  it('serializes http app errors with x-request-id', async () => {
    const response = toHttpErrorResponse({
      error: createAppError({
        domain: 'TRANSPORT',
        reason: 'METHOD_NOT_ALLOWED',
      }),
      requestId: 'req-http',
      path: '/api/test',
      allow: 'POST',
    })

    expect(response.status).toBe(405)
    expect(response.headers.get('x-request-id')).toBe('req-http')
    expect(response.headers.get('allow')).toBe('POST')
    await expect(response.json()).resolves.toMatchObject({
      error: {
        data: {
          appError: {
            machine: {
              domain: 'TRANSPORT',
              reason: 'METHOD_NOT_ALLOWED',
            },
          },
        },
      },
    })
  })

  it('serializes json-rpc app errors with appError in error.data', async () => {
    const response = toJsonRpcErrorResponse({
      error: createAppError({
        domain: 'TRANSPORT',
        reason: 'REQUEST_TIMEOUT',
      }),
      requestId: 'req-rpc',
      path: '/api/rpc',
      id: 7,
    })

    expect(response.status).toBe(408)
    await expect(response.json()).resolves.toMatchObject({
      jsonrpc: '2.0',
      id: 7,
      error: {
        data: {
          appError: {
            machine: {
              domain: 'TRANSPORT',
              reason: 'REQUEST_TIMEOUT',
            },
          },
        },
      },
    })
  })
})
