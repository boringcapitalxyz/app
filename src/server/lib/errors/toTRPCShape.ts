import { TRPC_ERROR_CODES_BY_KEY } from '@trpc/server/rpc'

import { logAppError } from './logAppError'
import { normalizeUnknownError } from './normalizeUnknownError'
import { serializePublicError } from './appError'

function resolveTrpcCode(
  value: string | undefined,
): keyof typeof TRPC_ERROR_CODES_BY_KEY {
  if (value && value in TRPC_ERROR_CODES_BY_KEY) {
    return value as keyof typeof TRPC_ERROR_CODES_BY_KEY
  }
  return 'INTERNAL_SERVER_ERROR'
}

export function toTRPCShape<
  TShape extends {
    code: number
    message: string
    data: Record<string, unknown>
  },
>(args: {
  shape: TShape
  error: unknown
  ctx?: { requestId: string } | undefined
  path?: string
  input: unknown
}): TShape & {
  data: TShape['data'] & {
    appError: ReturnType<typeof serializePublicError>
  }
} {
  const normalized = normalizeUnknownError({
    error: args.error,
    requestId: args.ctx?.requestId,
    path: args.path,
    input: args.input,
  })
  logAppError(normalized)

  const trpcCode = resolveTrpcCode(normalized.transport?.trpcCode)
  const httpStatus = normalized.transport?.httpStatus ?? 500

  return {
    ...args.shape,
    code: TRPC_ERROR_CODES_BY_KEY[trpcCode],
    message: normalized.appError.user.message,
    data: {
      ...args.shape.data,
      code: trpcCode,
      httpStatus,
      path: args.path ?? (args.shape.data.path as string | undefined),
      appError: serializePublicError(normalized),
    },
  }
}
