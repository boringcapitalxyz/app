import { describe, expect, it } from 'vitest'

import { rethrowMarketDataErrorAsTRPC } from './marketDataErrors'
import type { AppError } from '@/server/lib/errors/appError'
import { isAppError } from '@/server/lib/errors/appError'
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
  it('maps RATE_LIMITED to MARKET_DATA.RATE_LIMITED', () => {
    const err = captureThrown(() => {
      rethrowMarketDataErrorAsTRPC(
        new MarketDataError({
          code: 'RATE_LIMITED',
          message: 'rate limited',
        }),
      )
    })

    expect(isAppError(err)).toBe(true)
    expect((err as AppError).appError.machine).toMatchObject({
      domain: 'MARKET_DATA',
      reason: 'RATE_LIMITED',
    })
  })

  it('maps NO_DATA to MARKET_DATA.NO_DATA', () => {
    const err = captureThrown(() => {
      rethrowMarketDataErrorAsTRPC(
        new MarketDataError({
          code: 'NO_DATA',
          message: 'no data',
        }),
      )
    })

    expect(isAppError(err)).toBe(true)
    expect((err as AppError).appError.machine).toMatchObject({
      domain: 'MARKET_DATA',
      reason: 'NO_DATA',
    })
  })

  it('rethrows unknown errors unchanged', () => {
    const source = new Error('boom')
    const err = captureThrown(() => {
      rethrowMarketDataErrorAsTRPC(source)
    })

    expect(err).toBe(source)
  })
})
