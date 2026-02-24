import { useEffect, useState } from 'react'

import { WALLET_CONTEXT_FALLBACK, WalletContext } from './context'
import type { ComponentType, PropsWithChildren } from 'react'
import { AccountProvider } from '@/client/integrations/account/context'

type WalletProviderClientComponent = ComponentType<PropsWithChildren>

type WalletProviderProps = PropsWithChildren<{
  initialLocationSearch?: string
}>

export function WalletProvider({
  children,
  initialLocationSearch,
}: WalletProviderProps) {
  const [Impl, setImpl] = useState<WalletProviderClientComponent | null>(null)

  useEffect(() => {
    let cancelled = false

    void import('./provider.client').then((mod) => {
      if (cancelled) return
      setImpl(() => mod.WalletProviderClient)
    })

    return () => {
      cancelled = true
    }
  }, [])

  if (!Impl) {
    return (
      <WalletContext.Provider value={WALLET_CONTEXT_FALLBACK}>
        <AccountProvider initialLocationSearch={initialLocationSearch}>
          {children}
        </AccountProvider>
      </WalletContext.Provider>
    )
  }

  return (
    <Impl>
      <AccountProvider initialLocationSearch={initialLocationSearch}>
        {children}
      </AccountProvider>
    </Impl>
  )
}

export {
  useAccount,
  useAccountWallet as useWallet,
} from '@/client/integrations/account/context'
export { useConnectedWalletContext as useConnectedWallet } from './context'
export type {
  ChainType,
  WalletState,
  WalletTransferParams,
  WalletTransferResult,
} from './context'
