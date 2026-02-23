import { TRPCError } from '@trpc/server'

import { isMarketDataError } from '@/server/services/marketData'

export function rethrowMarketDataErrorAsTRPC(err: unknown): never {
  if (!isMarketDataError(err)) {
    throw err
  }

  switch (err.code) {
    case 'RATE_LIMITED':
      throw new TRPCError({
        code: 'TOO_MANY_REQUESTS',
        message: err.message,
        cause: err,
      })
    case 'NO_DATA':
    case 'NO_MAPPING':
    case 'INVALID_BASE_PRICE':
    case 'INVALID_BUCKET_WEIGHTS':
    case 'NO_OVERLAP':
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: err.message,
        cause: err,
      })
    case 'UPSTREAM_UNAVAILABLE':
      throw new TRPCError({
        code: 'INTERNAL_SERVER_ERROR',
        message: err.message,
        cause: err,
      })
    default:
      throw new TRPCError({
        code: 'INTERNAL_SERVER_ERROR',
        message: err.message,
        cause: err,
      })
  }
}
