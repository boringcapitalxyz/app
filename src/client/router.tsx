import { createRouter } from '@tanstack/react-router'
import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query'
import '@/client/integrations/polyfills'

// Import the generated route tree
import { routeTree } from '../routeTree.gen'

import * as TanstackQuery from './integrations/tanstack-query/root-provider'
import { NearWalletProvider } from './integrations/near/wallet'
import { WalletProvider } from './integrations/wallet'

// Create a new router instance
export const getRouter = () => {
  const rqContext = TanstackQuery.getContext()

  const router = createRouter({
    routeTree,
    context: {
      ...rqContext,
    },
    Wrap: ({ children }) => (
      <TanstackQuery.Provider queryClient={rqContext.queryClient}>
        <NearWalletProvider>
          <WalletProvider
            initialLocationSearch={router.state.location.searchStr}
          >
            {children}
          </WalletProvider>
        </NearWalletProvider>
      </TanstackQuery.Provider>
    ),

    defaultPreload: 'intent',
  })

  setupRouterSsrQueryIntegration({ router, queryClient: rqContext.queryClient })

  return router
}
