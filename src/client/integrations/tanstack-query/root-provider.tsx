import { QueryClient } from '@tanstack/react-query'
import superjson from 'superjson'
import {
  createTRPCClient,
  httpBatchLink,
  httpBatchStreamLink,
  splitLink,
} from '@trpc/client'
import { createTRPCOptionsProxy } from '@trpc/tanstack-react-query'

import type { TRPCRouter } from '@/server/trpc/router'

import { TRPCProvider } from '@/client/integrations/trpc/react'

function fetchWithCredentials(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  // Ensure session cookies are included in browser requests (and Set-Cookie is
  // honored), even if the app is served behind a proxy that changes origins.
  return globalThis.fetch(input, {
    ...(init ?? {}),
    credentials: 'include',
  })
}

function getUrl() {
  if (typeof window !== 'undefined') return '/api/trpc'

  const defaultPort = import.meta.env.DEV ? 6543 : 3000
  const port = Number(process.env.PORT ?? defaultPort)

  return `http://localhost:${Number.isFinite(port) ? port : defaultPort}/api/trpc`
}

export const trpcClient = createTRPCClient<TRPCRouter>({
  links: [
    splitLink({
      condition(op) {
        return op.path.startsWith('auth.')
      },
      true: httpBatchLink({
        transformer: superjson,
        url: getUrl(),
        fetch: fetchWithCredentials,
      }),
      false: httpBatchStreamLink({
        transformer: superjson,
        url: getUrl(),
        fetch: fetchWithCredentials,
      }),
    }),
  ],
})

export function getContext() {
  const queryClient = new QueryClient({
    defaultOptions: {
      dehydrate: { serializeData: superjson.serialize },
      hydrate: { deserializeData: superjson.deserialize },
    },
  })

  const serverHelpers = createTRPCOptionsProxy({
    client: trpcClient,
    queryClient: queryClient,
  })
  return {
    queryClient,
    trpc: serverHelpers,
  }
}

export function Provider({
  children,
  queryClient,
}: {
  children: React.ReactNode
  queryClient: QueryClient
}) {
  return (
    <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
      {children}
    </TRPCProvider>
  )
}
