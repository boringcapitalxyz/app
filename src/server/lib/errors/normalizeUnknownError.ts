import { TRPCError } from '@trpc/server'
import { ZodError } from 'zod'

import {
  applyAppErrorContext,
  createAppError,
  createFieldError,
  createValidationAppError,
  isAppError,
} from './appError'
import type {
  AppTransportMetadata,
  DomainReasonMap,
  ErrorDomain,
} from '@/shared/errors'
import type { MarketDataErrorCode } from '@/server/services/marketData'
import {
  buildUnitsValidationUserMessage,
  inferLegacyMachineFromMessage,
} from '@/shared/errors'
import { classifyOneClickQuoteError } from '@/server/integrations/oneclickErrors'
import { UnitsError } from '@/shared/domain/units'
import { HTTPError } from '@/server/lib/http'
import { NearRpcError } from '@/server/integrations/nearRpc'
import { isMarketDataError } from '@/server/services/marketData'

function withContext(
  err: ReturnType<typeof createAppError>,
  args: NormalizeUnknownErrorArgs,
) {
  return applyAppErrorContext(err, {
    requestId: args.requestId,
    path: args.path,
    input: args.input,
  })
}

type NormalizeUnknownErrorArgs = {
  error: unknown
  requestId?: string
  path?: string
  input?: unknown
  fallback?: {
    domain: ErrorDomain
    reason: DomainReasonMap[ErrorDomain]
    transport?: AppTransportMetadata
  }
}

function isRequiredIssue(issue: {
  code?: string
  message?: string
  path: Array<unknown>
}) {
  return (
    issue.code === 'invalid_type' ||
    /required/i.test(issue.message ?? '') ||
    (issue.path.length > 0 &&
      /expected .* received undefined/i.test(issue.message ?? ''))
  )
}

function normalizeZodError(err: ZodError, args: NormalizeUnknownErrorArgs) {
  const fieldErrors = err.issues.map((issue) =>
    createFieldError({
      field: issue.path.length ? issue.path.join('.') : 'root',
      reason: isRequiredIssue(issue) ? 'FIELD_REQUIRED' : 'FIELD_INVALID',
      message: issue.message || 'Invalid value.',
    }),
  )

  const topReason = fieldErrors.some(
    (fieldError) => fieldError.machine.reason === 'FIELD_REQUIRED',
  )
    ? 'FIELD_REQUIRED'
    : 'FIELD_INVALID'

  return withContext(
    createValidationAppError({
      reason: topReason,
      fieldErrors,
      cause: err,
      internalDebug: {
        causeName: err.name,
        causeMessage: err.message,
        stack: err.stack,
      },
    }),
    args,
  )
}

function marketDataReasonFromCode(code: MarketDataErrorCode) {
  switch (code) {
    case 'RATE_LIMITED':
    case 'NO_DATA':
    case 'NO_MAPPING':
    case 'INVALID_BUCKET_WEIGHTS':
    case 'NO_OVERLAP':
    case 'UPSTREAM_UNAVAILABLE':
    case 'INVALID_BASE_PRICE':
      return code
  }
}

function normalizeByLegacyMessage(
  message: string,
  args: NormalizeUnknownErrorArgs,
  cause: unknown,
  extra?: {
    transport?: AppTransportMetadata
    internalDebug?: Record<string, unknown>
  },
) {
  const inferred = inferLegacyMachineFromMessage(message)
  if (!inferred) return null

  return withContext(
    createAppError({
      domain: inferred.machine.domain,
      reason: inferred.machine.reason,
      debug: inferred.debug,
      internalDebug: {
        ...(extra?.internalDebug ?? {}),
        causeName: cause instanceof Error ? cause.name : undefined,
        causeMessage: cause instanceof Error ? cause.message : undefined,
        stack: cause instanceof Error ? cause.stack : undefined,
      },
      transport: extra?.transport,
      cause,
    }),
    args,
  )
}

function defaultTransportFromTrpcCode(
  code: TRPCError['code'],
): AppTransportMetadata {
  switch (code) {
    case 'UNAUTHORIZED':
      return { trpcCode: 'UNAUTHORIZED', httpStatus: 401 }
    case 'FORBIDDEN':
      return { trpcCode: 'FORBIDDEN', httpStatus: 403 }
    case 'NOT_FOUND':
      return { trpcCode: 'NOT_FOUND', httpStatus: 404 }
    case 'BAD_REQUEST':
      return { trpcCode: 'BAD_REQUEST', httpStatus: 400 }
    case 'PRECONDITION_FAILED':
      return { trpcCode: 'PRECONDITION_FAILED', httpStatus: 412 }
    case 'CONFLICT':
      return { trpcCode: 'CONFLICT', httpStatus: 409 }
    case 'TOO_MANY_REQUESTS':
      return { trpcCode: 'TOO_MANY_REQUESTS', httpStatus: 429 }
    case 'TIMEOUT':
      return { trpcCode: 'TIMEOUT', httpStatus: 408 }
    case 'SERVICE_UNAVAILABLE':
      return { trpcCode: 'SERVICE_UNAVAILABLE', httpStatus: 503 }
    case 'BAD_GATEWAY':
      return { trpcCode: 'BAD_GATEWAY', httpStatus: 502 }
    default:
      return { trpcCode: code, httpStatus: 500 }
  }
}

function buildHttpErrorInternalDebug(err: HTTPError) {
  return {
    upstream: {
      service: err.service,
      status: err.status,
      correlationId: err.correlationId,
      url: err.url,
      retryable: err.retryable,
    },
    causeName: err.name,
    causeMessage: err.message,
    stack: err.stack,
  }
}

function normalizeOneClickHttpError(
  err: HTTPError,
  args: NormalizeUnknownErrorArgs,
) {
  if (err.service !== 'oneclick') return null

  const classification = classifyOneClickQuoteError(err)
  if (classification.kind === 'NO_LIQUIDITY') {
    return withContext(
      createAppError({
        domain: 'QUOTE',
        reason: 'NO_LIQUIDITY',
        cause: err,
        internalDebug: buildHttpErrorInternalDebug(err),
      }),
      args,
    )
  }

  if (classification.kind === 'TOO_SMALL_OR_UNROUTABLE') {
    return withContext(
      createAppError({
        domain: 'QUOTE',
        reason: 'ROUTE_AMOUNT_TOO_SMALL',
        cause: err,
        internalDebug: buildHttpErrorInternalDebug(err),
      }),
      args,
    )
  }

  if (classification.kind === 'UPSTREAM_UNAVAILABLE') {
    return withContext(
      createAppError({
        domain: 'QUOTE',
        reason: 'UPSTREAM_UNAVAILABLE',
        cause: err,
        internalDebug: buildHttpErrorInternalDebug(err),
      }),
      args,
    )
  }

  return null
}

function normalizeHTTPError(err: HTTPError, args: NormalizeUnknownErrorArgs) {
  const normalizedOneClick = normalizeOneClickHttpError(err, args)
  if (normalizedOneClick) return normalizedOneClick

  const legacyMatch = normalizeByLegacyMessage(err.message, args, err, {
    internalDebug: buildHttpErrorInternalDebug(err),
  })
  if (legacyMatch) return legacyMatch

  if (err.status === 429) {
    return withContext(
      createAppError({
        domain: err.service === 'oneclick' ? 'QUOTE' : 'TRANSPORT',
        reason:
          err.service === 'oneclick' ? 'RATE_LIMITED' : 'UPSTREAM_UNAVAILABLE',
        cause: err,
        internalDebug: buildHttpErrorInternalDebug(err),
      }),
      args,
    )
  }

  if (err.status >= 500) {
    return withContext(
      createAppError({
        domain: err.service === 'oneclick' ? 'QUOTE' : 'TRANSPORT',
        reason:
          err.service === 'oneclick'
            ? 'UPSTREAM_UNAVAILABLE'
            : 'UPSTREAM_UNAVAILABLE',
        cause: err,
        internalDebug: buildHttpErrorInternalDebug(err),
      }),
      args,
    )
  }

  return withContext(
    createAppError({
      domain: err.service === 'oneclick' ? 'QUOTE' : 'SYSTEM',
      reason: err.service === 'oneclick' ? 'REQUEST_FAILED' : 'UNEXPECTED',
      cause: err,
      internalDebug: buildHttpErrorInternalDebug(err),
    }),
    args,
  )
}

function normalizeUnitsError(err: UnitsError, args: NormalizeUnknownErrorArgs) {
  const reason =
    err.reason === 'INVALID_DECIMALS'
      ? 'INVALID_DECIMALS'
      : err.reason === 'INVALID_DECIMAL_STRING'
        ? 'INVALID_DECIMAL_STRING'
        : 'TOO_MANY_DECIMAL_PLACES'

  return withContext(
    createAppError({
      domain: 'VALIDATION',
      reason,
      userMessage: buildUnitsValidationUserMessage({
        reason,
        maxDecimalPlaces: err.maxDecimalPlaces,
      }),
      cause: err,
      internalDebug: {
        causeName: err.name,
        causeMessage: err.message,
        stack: err.stack,
      },
    }),
    args,
  )
}

export function normalizeUnknownError(
  args: NormalizeUnknownErrorArgs,
): ReturnType<typeof createAppError> {
  const { error } = args

  if (isAppError(error)) {
    return applyAppErrorContext(error, {
      requestId: args.requestId,
      path: args.path,
      input: args.input,
    })
  }

  if (error instanceof ZodError) {
    return normalizeZodError(error, args)
  }

  if (isMarketDataError(error)) {
    return withContext(
      createAppError({
        domain: 'MARKET_DATA',
        reason: marketDataReasonFromCode(error.code),
        cause: error,
        internalDebug: {
          causeName: error.name,
          causeMessage: error.message,
          stack: error.stack,
          input: error.details,
        },
      }),
      args,
    )
  }

  if (error instanceof HTTPError) {
    return normalizeHTTPError(error, args)
  }

  if (error instanceof UnitsError) {
    return normalizeUnitsError(error, args)
  }

  if (error instanceof NearRpcError) {
    return withContext(
      createAppError({
        domain: 'TRANSPORT',
        reason: 'JSON_RPC_UPSTREAM_ERROR',
        cause: error,
        internalDebug: {
          causeName: error.name,
          causeMessage: error.message,
          stack: error.stack,
          upstream: {
            service: 'near_rpc',
            code: error.code,
          },
        },
      }),
      args,
    )
  }

  if (error instanceof TRPCError) {
    if (isAppError(error.cause)) {
      const appError = applyAppErrorContext(error.cause, {
        requestId: args.requestId,
        path: args.path,
        input: args.input,
      })

      return createAppError({
        domain: appError.appError.machine.domain,
        reason: appError.appError.machine.reason,
        userMessage: appError.appError.user.message,
        debug: appError.appError.debug,
        internalDebug: appError.internalDebug,
        transport: {
          ...appError.transport,
          ...defaultTransportFromTrpcCode(error.code),
        },
        cause: appError,
        name: appError.name,
      })
    }

    const legacyMatch = normalizeByLegacyMessage(error.message, args, error, {
      transport: defaultTransportFromTrpcCode(error.code),
    })
    if (legacyMatch) return legacyMatch

    return withContext(
      createAppError({
        domain: args.fallback?.domain ?? 'SYSTEM',
        reason: args.fallback?.reason ?? 'UNEXPECTED',
        transport: {
          ...defaultTransportFromTrpcCode(error.code),
          ...args.fallback?.transport,
        },
        cause: error,
        internalDebug: {
          causeName: error.name,
          causeMessage: error.message,
          stack: error.stack,
        },
      }),
      args,
    )
  }

  if (error instanceof Error) {
    const legacyMatch = normalizeByLegacyMessage(error.message, args, error)
    if (legacyMatch) return legacyMatch
  }

  const fallback = args.fallback
  return withContext(
    createAppError({
      domain: fallback?.domain ?? 'SYSTEM',
      reason: fallback?.reason ?? 'UNEXPECTED',
      transport: fallback?.transport,
      cause: error,
      internalDebug: {
        causeName: error instanceof Error ? error.name : typeof error,
        causeMessage: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
      },
    }),
    args,
  )
}
