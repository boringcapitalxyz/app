import { TRPCError } from '@trpc/server'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { normalizeUnknownError } from './normalizeUnknownError'
import { UnitsError } from '@/shared/domain/units'
import { HTTPError } from '@/server/lib/http'

describe('normalizeUnknownError', () => {
  it('normalizes zod validation into field errors with request metadata', () => {
    const parsed = z
      .object({
        amount: z.string(),
        recipient: z.string(),
      })
      .safeParse({})

    expect(parsed.success).toBe(false)
    const error = normalizeUnknownError({
      error: parsed.error,
      requestId: 'req-1',
      path: 'withdraw.prepare',
    })

    expect(error.appError.machine.domain).toBe('VALIDATION')
    expect(error.appError.machine.reason).toBe('FIELD_REQUIRED')
    expect(error.appError.debug.requestId).toBe('req-1')
    expect(error.appError.debug.path).toBe('withdraw.prepare')
    expect(error.appError.debug.fieldErrors).toEqual([
      expect.objectContaining({ field: 'amount' }),
      expect.objectContaining({ field: 'recipient' }),
    ])
  })

  it('maps legacy oneclick http failures into structured quote errors', () => {
    const error = normalizeUnknownError({
      error: new HTTPError({
        message:
          'HTTP 400 Bad Request for https://1click.chaindefuser.com/v0/quote: No liquidity available correlationId=abc',
        status: 400,
        statusText: 'Bad Request',
        url: 'https://1click.chaindefuser.com/v0/quote',
        service: 'oneclick',
        correlationId: 'abc',
      }),
      requestId: 'req-2',
      path: 'orders.preview',
    })

    expect(error.appError.machine.domain).toBe('QUOTE')
    expect(error.appError.machine.reason).toBe('NO_LIQUIDITY')
    expect(error.appError.debug.requestId).toBe('req-2')
    expect(error.internalDebug.upstream).toMatchObject({
      service: 'oneclick',
      status: 400,
      correlationId: 'abc',
    })
  })

  it('does not infer quote policy from raw non-transport quote prose', () => {
    const error = normalizeUnknownError({
      error: new Error('No liquidity available'),
    })

    expect(error.appError.machine.domain).toBe('SYSTEM')
    expect(error.appError.machine.reason).toBe('UNEXPECTED')
    expect(error.appError.user.message).toBe('Something went wrong. Try again.')
    expect(error.internalDebug.causeMessage).toBe('No liquidity available')
  })

  it('maps UnitsError copy through catalog-backed validation messages', () => {
    const error = normalizeUnknownError({
      error: new UnitsError({
        reason: 'TOO_MANY_DECIMAL_PLACES',
        maxDecimalPlaces: 6,
      }),
    })

    expect(error.appError.machine).toMatchObject({
      domain: 'VALIDATION',
      reason: 'TOO_MANY_DECIMAL_PLACES',
    })
    expect(error.appError.user.message).toBe(
      'Amount has too many decimal places (max 6).',
    )
    expect(error.internalDebug.causeMessage).toBe(
      'Too many decimal places (max 6)',
    )
  })

  it('maps legacy trpc auth failures into structured auth errors', () => {
    const error = normalizeUnknownError({
      error: new TRPCError({
        code: 'UNAUTHORIZED',
        message: 'Login required',
      }),
    })

    expect(error.appError.machine.domain).toBe('AUTH')
    expect(error.appError.machine.reason).toBe('LOGIN_REQUIRED')
    expect(error.transport).toMatchObject({
      trpcCode: 'UNAUTHORIZED',
      httpStatus: 401,
    })
  })

  it('does not leak raw upstream http text for unmatched 4xx failures', () => {
    const error = normalizeUnknownError({
      error: new HTTPError({
        message:
          'HTTP 400 Bad Request for https://api.example.com/orders: upstream exploded correlationId=req-123',
        status: 400,
        statusText: 'Bad Request',
        url: 'https://api.example.com/orders',
        service: 'example',
        correlationId: 'req-123',
      }),
    })

    expect(error.appError.machine.domain).toBe('SYSTEM')
    expect(error.appError.machine.reason).toBe('UNEXPECTED')
    expect(error.appError.user.message).toBe('Something went wrong. Try again.')
    expect(error.internalDebug.causeMessage).toContain('upstream exploded')
  })

  it('does not leak unmatched trpc messages to the browser', () => {
    const error = normalizeUnknownError({
      error: new TRPCError({
        code: 'BAD_REQUEST',
        message: 'provider said something unsafe',
      }),
    })

    expect(error.appError.machine.domain).toBe('SYSTEM')
    expect(error.appError.machine.reason).toBe('UNEXPECTED')
    expect(error.appError.user.message).toBe('Something went wrong. Try again.')
    expect(error.internalDebug.causeMessage).toBe(
      'provider said something unsafe',
    )
  })
})
