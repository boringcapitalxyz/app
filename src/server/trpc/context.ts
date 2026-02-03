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
}): TRPCContext {
  return {
    request: opts.request,
    requestId: opts.request.headers.get('x-request-id') ?? crypto.randomUUID(),
    resHeaders: opts.resHeaders,
    session: getSessionFromRequest(opts.request),
  }
}
