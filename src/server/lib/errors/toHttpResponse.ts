import { TRPC_ERROR_CODES_BY_KEY } from '@trpc/server/rpc'

import { logAppError } from './logAppError'
import { normalizeUnknownError } from './normalizeUnknownError'
import { serializePublicError } from './appError'

function mergeHeaders(
  headers?: HeadersInit,
  requestId?: string,
  allow?: string,
): Headers {
  const next = new Headers(headers)
  next.set('content-type', 'application/json')
  if (requestId) next.set('x-request-id', requestId)
  if (allow) next.set('allow', allow)
  return next
}

export function toHttpErrorResponse(args: {
  error: unknown
  requestId?: string
  path?: string
  input?: unknown
  headers?: HeadersInit
  allow?: string
}): Response {
  const normalized = normalizeUnknownError({
    error: args.error,
    requestId: args.requestId,
    path: args.path,
    input: args.input,
  })
  logAppError(normalized)

  return Response.json(
    {
      error: {
        message: normalized.appError.user.message,
        data: {
          appError: serializePublicError(normalized),
        },
      },
    },
    {
      status: normalized.transport?.httpStatus ?? 500,
      headers: mergeHeaders(
        args.headers,
        normalized.appError.debug.requestId,
        args.allow,
      ),
    },
  )
}

export function toJsonRpcErrorResponse(args: {
  error: unknown
  requestId?: string
  path?: string
  input?: unknown
  id?: string | number | null
  headers?: HeadersInit
}): Response {
  const normalized = normalizeUnknownError({
    error: args.error,
    requestId: args.requestId,
    path: args.path,
    input: args.input,
  })
  logAppError(normalized)

  const trpcCode = normalized.transport?.trpcCode
  const fallbackCode =
    trpcCode && trpcCode in TRPC_ERROR_CODES_BY_KEY
      ? TRPC_ERROR_CODES_BY_KEY[
          trpcCode as keyof typeof TRPC_ERROR_CODES_BY_KEY
        ]
      : TRPC_ERROR_CODES_BY_KEY.INTERNAL_SERVER_ERROR

  return Response.json(
    {
      jsonrpc: '2.0',
      id: args.id ?? null,
      error: {
        code: normalized.transport?.jsonRpcCode ?? fallbackCode,
        message: normalized.appError.user.message,
        data: {
          appError: serializePublicError(normalized),
        },
      },
    },
    {
      status: normalized.transport?.httpStatus ?? 500,
      headers: mergeHeaders(args.headers, normalized.appError.debug.requestId),
    },
  )
}
