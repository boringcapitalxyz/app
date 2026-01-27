import { useMemo } from 'react'

import { TonConnectUIProvider } from '@tonconnect/ui-react'

import type { PropsWithChildren } from 'react'

export function TonProvider({ children }: PropsWithChildren) {
  const manifestUrl = useMemo(() => {
    if (import.meta.env.DEV) {
      return 'https://ton-connect.github.io/demo-dapp-with-wallet/tonconnect-manifest.json'
    }
    return new URL(
      '/tonconnect-manifest.json',
      window.location.origin,
    ).toString()
  }, [])

  return (
    <TonConnectUIProvider manifestUrl={manifestUrl}>
      {children}
    </TonConnectUIProvider>
  )
}
