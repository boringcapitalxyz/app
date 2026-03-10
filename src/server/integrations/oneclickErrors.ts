import { HTTPError } from '@/server/lib/http'
import { parseOneClickBridgeMinAmount } from '@/server/utils/oneclick'

export type OneClickQuoteErrorKind =
  | 'TOO_SMALL_OR_UNROUTABLE'
  | 'NO_LIQUIDITY'
  | 'UPSTREAM_UNAVAILABLE'
  | 'UNKNOWN'

export type OneClickQuoteErrorClassification = {
  kind: OneClickQuoteErrorKind
  amountFailure?: OneClickQuoteAmountFailure
  upstreamStatus?: number
  correlationId?: string
  retryable?: boolean
}

export type OneClickQuoteAmountFailure =
  | {
      kind: 'MIN_BRIDGE_AMOUNT'
      minimumBase: bigint
      minimumDisplayAmount: string
    }
  | {
      kind: 'ROUTE_AMOUNT_TOO_SMALL'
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
  return getOneClickQuoteAmountFailure(err)?.kind === 'MIN_BRIDGE_AMOUNT'
}

export function getOneClickQuoteAmountFailure(
  err: unknown,
): OneClickQuoteAmountFailure | null {
  if (!(err instanceof HTTPError)) return null
  if (err.status !== 400) return null

  const details = getOneClickErrorDetails(err)
  if (/amount is too low for bridge/i.test(details)) {
    const minimumDisplayAmount = parseOneClickBridgeMinAmount(details)
    if (!minimumDisplayAmount) {
      return { kind: 'ROUTE_AMOUNT_TOO_SMALL' }
    }

    return {
      kind: 'MIN_BRIDGE_AMOUNT',
      minimumBase: BigInt(minimumDisplayAmount),
      minimumDisplayAmount,
    }
  }

  if (/failed to get quote/i.test(details)) {
    return { kind: 'ROUTE_AMOUNT_TOO_SMALL' }
  }

  return null
}

export function classifyOneClickQuoteError(
  err: unknown,
): OneClickQuoteErrorClassification {
  if (err instanceof HTTPError) {
    const amountFailure = getOneClickQuoteAmountFailure(err)

    if (amountFailure) {
      return {
        kind: 'TOO_SMALL_OR_UNROUTABLE',
        amountFailure,
        upstreamStatus: err.status,
        correlationId: err.correlationId,
        retryable: err.retryable,
      }
    }

    const details = getOneClickErrorDetails(err)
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
