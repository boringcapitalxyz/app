import { TRPCError } from '@trpc/server'
import { describe, expect, it } from 'vitest'

import { rethrowMarketDataErrorAsTRPC } from './marketDataErrors'
import { MarketDataError } from '@/server/services/marketData'

function captureThrown(fn: () => void): unknown {
  try {
    fn()
    return undefined
  } catch (err) {
    return err
  }
}

describe('marketDataErrors mapper', () => {
  it('maps RATE_LIMITED to TOO_MANY_REQUESTS', () => {
    const err = captureThrown(() => {
      rethrowMarketDataErrorAsTRPC(
        new MarketDataError({
          code: 'RATE_LIMITED',
          message: 'rate limited',
        }),
      )
    })

    expect(err).toBeInstanceOf(TRPCError)
    expect((err as TRPCError).code).toBe('TOO_MANY_REQUESTS')
  })

  it('maps NO_DATA to BAD_REQUEST', () => {
    const err = captureThrown(() => {
      rethrowMarketDataErrorAsTRPC(
        new MarketDataError({
          code: 'NO_DATA',
          message: 'no data',
        }),
      )
    })

    expect(err).toBeInstanceOf(TRPCError)
    expect((err as TRPCError).code).toBe('BAD_REQUEST')
  })

  it('rethrows unknown errors unchanged', () => {
    const source = new Error('boom')
    const err = captureThrown(() => {
      rethrowMarketDataErrorAsTRPC(source)
    })

    expect(err).toBe(source)
  })
})
