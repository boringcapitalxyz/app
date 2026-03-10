import { describe, expect, it } from 'vitest'

import { createAppError } from './appError'
import { toTRPCShape } from './toTRPCShape'
import { UnitsError } from '@/shared/domain/units'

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

  it('uses centralized UnitsError copy when normalizing unknown errors', () => {
    const shape = toTRPCShape({
      shape: {
        code: -32603,
        message: 'boom',
        data: {
          code: 'INTERNAL_SERVER_ERROR',
          httpStatus: 500,
        },
      },
      error: new UnitsError({
        reason: 'TOO_MANY_DECIMAL_PLACES',
        maxDecimalPlaces: 4,
      }),
      ctx: { requestId: 'req-units' },
      path: 'orders.preview',
      input: undefined,
    })

    expect(shape.message).toBe('Amount has too many decimal places (max 4).')
    expect(shape.data.appError).toMatchObject({
      machine: {
        domain: 'VALIDATION',
        reason: 'TOO_MANY_DECIMAL_PLACES',
      },
      debug: {
        requestId: 'req-units',
        path: 'orders.preview',
      },
    })
  })
})
