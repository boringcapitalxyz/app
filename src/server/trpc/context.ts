export type TRPCContext = {
  request: Request
  requestId: string
}

export function createTRPCContext(opts: { request: Request }): TRPCContext {
  return {
    request: opts.request,
    requestId: opts.request.headers.get('x-request-id') ?? crypto.randomUUID(),
  }
}
