import { createFileRoute } from '@tanstack/react-router'
import { fetchRequestHandler } from '@trpc/server/adapters/fetch'

import { createTRPCContext } from '@/server/trpc/context'
import { trpcRouter } from '@/server/trpc/router'

function handler({ request }: { request: Request }) {
  const requestId = request.headers.get('x-request-id') ?? crypto.randomUUID()
  const reqHeaders = new Headers(request.headers)
  reqHeaders.set('x-request-id', requestId)
  const req = new Request(request, { headers: reqHeaders })

  return fetchRequestHandler({
    req,
    router: trpcRouter,
    endpoint: '/api/trpc',
    createContext: (opts) =>
      createTRPCContext({ request: req, resHeaders: opts.resHeaders }),
    responseMeta() {
      // This API is cookie-authenticated. Prevent intermediaries (CDNs, proxies,
      // browsers) from caching responses and serving stale "logged out" results
      // after login.
      return {
        headers: {
          'cache-control': 'no-store',
          pragma: 'no-cache',
          'x-request-id': requestId,
        },
      }
    },
  })
}

export const Route = createFileRoute('/api/trpc/$')({
  server: {
    handlers: {
      GET: handler,
      POST: handler,
    },
  },
})
