import { HTTPError } from '@/server/lib/http'

export type OneClickQuoteErrorKind =
  | 'TOO_SMALL_OR_UNROUTABLE'
  | 'NO_LIQUIDITY'
  | 'UPSTREAM_UNAVAILABLE'
  | 'UNKNOWN'

export type OneClickQuoteErrorClassification = {
  kind: OneClickQuoteErrorKind
  upstreamStatus?: number
  correlationId?: string
  retryable?: boolean
}

const NETWORK_ERROR_RE =
  /fetch failed|network|timed out|timeout|socket hang up|econnreset|eai_again|enotfound/i

export function sanitizeOneClickHttpErrorMessage(message: string): string {
  const match = message.match(/^HTTP \d+ [^:]+ for [^:]+: (.*)$/)
  const details = (match?.[1] ?? message).trim()
  return details.replace(/\s*correlationId=[0-9a-f-]+\b/gi, '').trim()
}

function getOneClickErrorDetails(err: HTTPError): string {
  const responseMessage = err.responseMessage?.trim()
  if (responseMessage) {
    return responseMessage
  }

  return sanitizeOneClickHttpErrorMessage(err.message)
}

export function isOneClickBridgeAmountTooLowError(
  err: unknown,
): err is HTTPError {
  if (!(err instanceof HTTPError)) return false
  if (err.status !== 400) return false
  return /amount is too low for bridge/i.test(getOneClickErrorDetails(err))
}

export function classifyOneClickQuoteError(
  err: unknown,
): OneClickQuoteErrorClassification {
  if (err instanceof HTTPError) {
    const details = getOneClickErrorDetails(err)

    if (
      err.status === 400 &&
      (/amount is too low for bridge/i.test(details) ||
        /failed to get quote/i.test(details))
    ) {
      return {
        kind: 'TOO_SMALL_OR_UNROUTABLE',
        upstreamStatus: err.status,
        correlationId: err.correlationId,
        retryable: err.retryable,
      }
    }

    if (err.status === 400 && /no liquidity available/i.test(details)) {
      return {
        kind: 'NO_LIQUIDITY',
        upstreamStatus: err.status,
        correlationId: err.correlationId,
        retryable: err.retryable,
      }
    }

    if (err.status >= 500 || err.status === 429) {
      return {
        kind: 'UPSTREAM_UNAVAILABLE',
        upstreamStatus: err.status,
        correlationId: err.correlationId,
        retryable: err.retryable,
      }
    }

    return {
      kind: 'UNKNOWN',
      upstreamStatus: err.status,
      correlationId: err.correlationId,
      retryable: err.retryable,
    }
  }

  if (err instanceof Error && NETWORK_ERROR_RE.test(err.message)) {
    return {
      kind: 'UPSTREAM_UNAVAILABLE',
      retryable: true,
    }
  }

  return { kind: 'UNKNOWN' }
}
