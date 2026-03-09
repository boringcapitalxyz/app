import { describe, expect, it } from 'vitest'

import { createAppError } from './appError'
import { toTRPCShape } from './toTRPCShape'

describe('toTRPCShape', () => {
  it('injects public appError data and safe transport metadata', () => {
    const shape = toTRPCShape({
      shape: {
        code: -32603,
        message: 'boom',
        data: {
          code: 'INTERNAL_SERVER_ERROR',
          httpStatus: 500,
        },
      },
      error: createAppError({
        domain: 'AUTH',
        reason: 'LOGIN_REQUIRED',
      }),
      ctx: { requestId: 'req-3' },
      path: 'auth.login',
      input: undefined,
    })

    expect(shape.message).toBe('Sign in to continue.')
    expect(shape.data.code).toBe('UNAUTHORIZED')
    expect(shape.data.httpStatus).toBe(401)
    expect(shape.data.appError).toMatchObject({
      machine: {
        domain: 'AUTH',
        reason: 'LOGIN_REQUIRED',
      },
      debug: {
        requestId: 'req-3',
        path: 'auth.login',
      },
    })
  })
})
