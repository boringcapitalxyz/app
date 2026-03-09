import { describe, expect, it } from 'vitest'

import {
  createClientAppError,
  normalizeAppError,
  toAppErrorError,
} from './appError'

describe('normalizeAppError', () => {
  it('prefers structured transport appError payloads', () => {
    const error = normalizeAppError({
      data: {
        appError: {
          machine: {
            domain: 'ORDER',
            reason: 'QUOTE_EXPIRED',
            code: 'ORDER_QUOTE_EXPIRED',
          },
          user: {
            message: 'Quote expired. Review again.',
          },
          debug: {
            requestId: 'req-client',
          },
        },
      },
      message: 'legacy message',
    })

    expect(error.machine.reason).toBe('QUOTE_EXPIRED')
    expect(error.user.message).toBe('Quote expired. Review again.')
    expect(error.debug.requestId).toBe('req-client')
  })

  it('falls back to legacy message normalization during rollout', () => {
    const error = normalizeAppError(new Error('No liquidity available'))

    expect(error.machine.domain).toBe('QUOTE')
    expect(error.machine.reason).toBe('NO_LIQUIDITY')
    expect(error.user.message).toBe(
      'No liquidity is available for one or more routes.',
    )
  })

  it('accepts client-created app errors attached to Error objects', () => {
    const error = normalizeAppError(
      toAppErrorError(
        createClientAppError({
          domain: 'ORDER',
          reason: 'PUBLISH_AMBIGUOUS',
          userMessage: 'Retry to resume the prepared draft.',
        }),
      ),
    )

    expect(error.machine).toMatchObject({
      domain: 'ORDER',
      reason: 'PUBLISH_AMBIGUOUS',
    })
    expect(error.user.message).toBe('Retry to resume the prepared draft.')
    expect(error.debug.retryable).toBe(true)
  })
})
