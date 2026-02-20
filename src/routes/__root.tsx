import {
  HeadContent,
  Link,
  Scripts,
  createRootRouteWithContext,
  useRouterState,
} from '@tanstack/react-router'
import { useIsFetching } from '@tanstack/react-query'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'
import { TanStackDevtools } from '@tanstack/react-devtools'

import boringLogoMUrl from '@assets/boringlogo-m.svg?url'
import faviconUrl from '@assets/boringlogo-s.svg?url'
import appCss from '../styles.css?url'
import type { TRPCOptionsProxy } from '@trpc/tanstack-react-query'
import type { QueryClient } from '@tanstack/react-query'
import type { TRPCRouter } from '@/server/trpc/router'
import TanStackQueryDevtools from '@/client/integrations/tanstack-query/devtools'
import { Header } from '@/client/ui/layout'

interface MyRouterContext {
  queryClient: QueryClient

  trpc: TRPCOptionsProxy<TRPCRouter>
}

function getPublicOrigin(): string | null {
  if (typeof window !== 'undefined') return window.location.origin

  const raw = (process.env.APP_PUBLIC_BASE_URL ?? '').trim()
  if (!raw) return null

  try {
    return new URL(raw).origin
  } catch {
    return null
  }
}

function getOgLogoUrl(): string {
  const preferredPath = boringLogoMUrl.trim() || '/assets/boringlogo-m.svg'
  const relativeOrAbsolute = preferredPath.startsWith('/')
    ? preferredPath
    : `/${preferredPath}`
  const origin = getPublicOrigin()
  if (!origin) return relativeOrAbsolute

  try {
    return new URL(relativeOrAbsolute, origin).toString()
  } catch {
    return relativeOrAbsolute
  }
}

export const Route = createRootRouteWithContext<MyRouterContext>()({
  head: () => ({
    meta: [
      {
        charSet: 'utf-8',
      },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1',
      },
      {
        title: 'The Boring Capital',
      },
      {
        property: 'og:logo',
        content: getOgLogoUrl(),
      },
    ],
    links: [
      {
        rel: 'stylesheet',
        href: appCss,
      },
      {
        rel: 'icon',
        type: 'image/svg+xml',
        href: faviconUrl,
      },
    ],
  }),

  shellComponent: RootDocument,
  notFoundComponent: NotFoundPage,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <GlobalPendingTopBar />
        <AlphaDisclaimerBanner />
        <div className="t-container max-w-[960px]">
          <Header />
          <div className="mt-3 space-y-1">
            <div className="text-t14">The Boring Capital</div>
            <div className="text-t13 text-muted">Make investing boring.</div>
            <div className="text-t13 text-muted">
              Diversified exposure in one click.
            </div>
          </div>
          {children}
          <footer className="mt-5 border-t border-ink pt-3 text-t9 text-muted">
            POWERED BY{' '}
            <a
              href="https://near.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="t-link"
            >
              NEAR INTENTS
            </a>
          </footer>
        </div>
        {import.meta.env.DEV ? (
          <TanStackDevtools
            config={{
              position: 'bottom-right',
            }}
            plugins={[
              {
                name: 'Tanstack Router',
                render: <TanStackRouterDevtoolsPanel />,
              },
              TanStackQueryDevtools,
            ]}
          />
        ) : null}
        <Scripts />
      </body>
    </html>
  )
}

function GlobalPendingTopBar() {
  const isRoutePending = useRouterState({
    select: (s) => s.isLoading || s.matches.some((m) => m.status === 'pending'),
    structuralSharing: true,
  })
  const activeNonPollingFetches = useIsFetching({
    predicate: (query) => {
      const isPollingQuery = query.observers.some((observer) => {
        const interval = observer.options.refetchInterval
        return typeof interval === 'number' || typeof interval === 'function'
      })
      return query.state.fetchStatus === 'fetching' && !isPollingQuery
    },
  })
  const isPending = isRoutePending || activeNonPollingFetches > 0

  return (
    <div
      aria-hidden
      className={[
        'pointer-events-none fixed inset-x-0 top-0 z-50 h-px bg-ink transition-opacity duration-150',
        isPending ? 'opacity-100' : 'opacity-0',
      ].join(' ')}
    />
  )
}

function AlphaDisclaimerBanner() {
  return (
    <div className="t-container max-w-[960px]">
      <div className="border border-red-500 p-1">
        <p className="text-t12 leading-snug">
          <span className="font-bold text-ink">DISCLAIMER:</span>{' '}
          <span className="text-muted">
            This product is in alpha and may be unstable or behave unexpectedly.
            Cryptoassets are high risk and you should be prepared to lose all
            the money you invest. Nothing here is financial advice or a
            recommendation. You are responsible for your decisions and should
            not expect to be protected if something goes wrong. This project has
            no official token and is not affiliated with any existing token.
          </span>
        </p>
      </div>
    </div>
  )
}

function NotFoundPage() {
  return (
    <main className="mt-4">
      <h1 className="text-t14 font-bold">NOT FOUND</h1>
      <p className="mt-1 text-t12 text-muted">
        The page you’re looking for doesn’t exist.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link to="/" className="t-btn t-btn-primary">
          Home
        </Link>
        <Link to="/buckets" className="t-btn">
          Buckets
        </Link>
      </div>
    </main>
  )
}
