import { isMarketDataError } from '@/server/services/marketData'
import { createAppError } from '@/server/lib/errors/appError'

export function rethrowMarketDataErrorAsTRPC(err: unknown): never {
  if (!isMarketDataError(err)) {
    throw err
  }

  switch (err.code) {
    case 'RATE_LIMITED':
      throw createAppError({
        domain: 'MARKET_DATA',
        reason: 'RATE_LIMITED',
        cause: err,
      })
    case 'NO_DATA':
    case 'NO_MAPPING':
    case 'INVALID_BUCKET_WEIGHTS':
    case 'NO_OVERLAP':
    case 'INVALID_BASE_PRICE':
      throw createAppError({
        domain: 'MARKET_DATA',
        reason: err.code,
        cause: err,
        internalDebug: {
          input: err.details,
        },
      })
    case 'UPSTREAM_UNAVAILABLE':
      throw createAppError({
        domain: 'MARKET_DATA',
        reason: 'UPSTREAM_UNAVAILABLE',
        cause: err,
      })
    default:
      throw createAppError({
        domain: 'SYSTEM',
        reason: 'UNEXPECTED',
        cause: err,
      })
  }
}
