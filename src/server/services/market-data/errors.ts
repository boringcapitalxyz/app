export type MarketDataErrorCode =
  | 'NO_DATA'
  | 'NO_MAPPING'
  | 'RATE_LIMITED'
  | 'INVALID_BUCKET_WEIGHTS'
  | 'NO_OVERLAP'
  | 'UPSTREAM_UNAVAILABLE'
  | 'INVALID_BASE_PRICE'

export class MarketDataError extends Error {
  readonly code: MarketDataErrorCode
  readonly details?: Record<string, unknown>

  constructor(args: {
    code: MarketDataErrorCode
    message: string
    details?: Record<string, unknown>
    cause?: unknown
  }) {
    super(args.message)
    this.name = 'MarketDataError'
    this.code = args.code
    this.details = args.details
    if (args.cause !== undefined) {
      ;(this as Error & { cause?: unknown }).cause = args.cause
    }
  }
}

export function isMarketDataError(err: unknown): err is MarketDataError {
  return err instanceof MarketDataError
}

export function toMarketDataError(
  err: unknown,
  fallback: {
    code: MarketDataErrorCode
    message: string
    details?: Record<string, unknown>
  },
): MarketDataError {
  if (isMarketDataError(err)) return err

  if (err instanceof Error) {
    return new MarketDataError({
      code: fallback.code,
      message: err.message,
      details: fallback.details,
      cause: err,
    })
  }

  return new MarketDataError({
    code: fallback.code,
    message: fallback.message,
    details: fallback.details,
    cause: err,
  })
}
