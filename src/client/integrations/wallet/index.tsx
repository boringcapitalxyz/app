import { useEffect, useState } from 'react'
import { WALLET_CONTEXT_FALLBACK, WalletContext } from './context'
import type { ComponentType, PropsWithChildren } from 'react'

type WalletProviderClientComponent = ComponentType<PropsWithChildren>

export function WalletProvider({ children }: PropsWithChildren) {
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
        {children}
      </WalletContext.Provider>
    )
  }

  return <Impl>{children}</Impl>
}

export { useWallet } from './context'
export type {
  ChainType,
  WalletState,
  WalletTransferParams,
  WalletTransferResult,
} from './context'
