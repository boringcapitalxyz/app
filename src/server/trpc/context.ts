import type { AppSession } from '@/server/utils/session'
import { getSessionFromRequest } from '@/server/utils/session'

export type TRPCContext = {
  request: Request
  requestId: string
  resHeaders: Headers
  session: AppSession | null
}

export function createTRPCContext(opts: {
  request: Request
  resHeaders: Headers
  requestId?: string
}): TRPCContext {
  const requestId =
    opts.requestId ??
    opts.request.headers.get('x-request-id') ??
    crypto.randomUUID()
  opts.resHeaders.set('x-request-id', requestId)

  return {
    request: opts.request,
    requestId,
    resHeaders: opts.resHeaders,
    session: getSessionFromRequest(opts.request),
  }
}
