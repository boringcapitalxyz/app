import { TRPCError, initTRPC } from '@trpc/server'
import superjson from 'superjson'

import type { TRPCContext } from './context'
import {
  applyAppErrorContext,
  createAppError,
  isAppError,
} from '@/server/lib/errors/appError'
import { toTRPCShape } from '@/server/lib/errors/toTRPCShape'

const t = initTRPC.context<TRPCContext>().create({
  transformer: superjson,
  errorFormatter(opts) {
    return toTRPCShape(opts)
  },
})

function resolveTrpcCode(value: string | undefined): TRPCError['code'] {
  if (!value) return 'INTERNAL_SERVER_ERROR'
  switch (value) {
    case 'BAD_REQUEST':
    case 'UNAUTHORIZED':
    case 'FORBIDDEN':
    case 'NOT_FOUND':
    case 'METHOD_NOT_SUPPORTED':
    case 'TIMEOUT':
    case 'CONFLICT':
    case 'PRECONDITION_FAILED':
    case 'PAYLOAD_TOO_LARGE':
    case 'UNSUPPORTED_MEDIA_TYPE':
    case 'UNPROCESSABLE_CONTENT':
    case 'PRECONDITION_REQUIRED':
    case 'TOO_MANY_REQUESTS':
    case 'CLIENT_CLOSED_REQUEST':
    case 'INTERNAL_SERVER_ERROR':
    case 'NOT_IMPLEMENTED':
    case 'BAD_GATEWAY':
    case 'SERVICE_UNAVAILABLE':
    case 'GATEWAY_TIMEOUT':
    case 'PARSE_ERROR':
      return value
    default:
      return 'INTERNAL_SERVER_ERROR'
  }
}

const mapAppErrorsToTRPC = t.middleware(async ({ ctx, next, path }) => {
  try {
    return await next()
  } catch (err) {
    if (!isAppError(err)) {
      throw err
    }

    const appError = applyAppErrorContext(err, {
      requestId: ctx.requestId,
      path,
    })

    throw new TRPCError({
      code: resolveTrpcCode(appError.transport?.trpcCode),
      message: appError.appError.user.message,
      cause: appError,
    })
  }
})

const requireSession = t.middleware(({ ctx, next }) => {
  if (!ctx.session) {
    const appError = createAppError({
      domain: 'AUTH',
      reason: 'LOGIN_REQUIRED',
      debug: {
        requestId: ctx.requestId,
        path: new URL(ctx.request.url).pathname,
      },
      internalDebug: {
        input: {
          method: ctx.request.method,
        },
      },
    })
    throw new TRPCError({
      code: 'UNAUTHORIZED',
      message: appError.appError.user.message,
      cause: appError,
    })
  }

  return next({
    ctx: {
      ...ctx,
      session: ctx.session,
    },
  })
})

export const createTRPCRouter = t.router
export const publicProcedure = t.procedure.use(mapAppErrorsToTRPC)
export const protectedProcedure = publicProcedure.use(requireSession)
