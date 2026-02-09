import { createFileRoute } from '@tanstack/react-router'
import { fetchRequestHandler } from '@trpc/server/adapters/fetch'

import { createTRPCContext } from '@/server/trpc/context'
import { trpcRouter } from '@/server/trpc/router'

function handler({ request }: { request: Request }) {
  return fetchRequestHandler({
    req: request,
    router: trpcRouter,
    endpoint: '/api/trpc',
    createContext: (opts) =>
      createTRPCContext({ request, resHeaders: opts.resHeaders }),
    responseMeta() {
      // This API is cookie-authenticated. Prevent intermediaries (CDNs, proxies,
      // browsers) from caching responses and serving stale "logged out" results
      // after login.
      return {
        headers: {
          'cache-control': 'no-store',
          pragma: 'no-cache',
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
