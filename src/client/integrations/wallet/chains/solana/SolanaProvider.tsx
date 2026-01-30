import { useMemo } from 'react'

import { WalletAdapterNetwork } from '@solana/wallet-adapter-base'
import {
  ConnectionProvider,
  WalletProvider as SolanaWalletProvider,
  WalletContext,
  useWallet as useSolanaWallet,
} from '@solana/wallet-adapter-react'
import { WalletModalProvider } from '@solana/wallet-adapter-react-ui'
import {
  PhantomWalletAdapter,
  SolflareWalletAdapter,
  WalletConnectWalletAdapter,
} from '@solana/wallet-adapter-wallets'

import type { Adapter } from '@solana/wallet-adapter-base'
import type { PropsWithChildren } from 'react'
import { clientEnv } from '@/client/env'
import { WALLETCONNECT_PROJECT_ID } from '@/client/integrations/wallet/shared/walletConnect'

function DedupedStandardWalletsProvider({ children }: PropsWithChildren) {
  const ctx = useSolanaWallet()

  const wallets = useMemo(() => {
    const seen = new Set<string>()
    return ctx.wallets.filter((w) => {
      const name = w.adapter.name
      if (seen.has(name)) return false
      seen.add(name)
      return true
    })
  }, [ctx.wallets])

  const value = useMemo(() => {
    return { ...ctx, wallets }
  }, [ctx, wallets])

  return (
    <WalletContext.Provider value={value}>{children}</WalletContext.Provider>
  )
}

export function SolanaProvider({ children }: PropsWithChildren) {
  const network = WalletAdapterNetwork.Mainnet
  const endpoint = clientEnv.SOLANA_RPC_ENDPOINT

  const wallets = useMemo(() => {
    const adapters: Array<Adapter> = [
      new PhantomWalletAdapter(),
      new SolflareWalletAdapter(),
    ]
    if (WALLETCONNECT_PROJECT_ID) {
      adapters.push(
        new WalletConnectWalletAdapter({
          network,
          options: { projectId: WALLETCONNECT_PROJECT_ID },
        }),
      )
    }
    return adapters
  }, [network])

  return (
    <ConnectionProvider endpoint={endpoint}>
      <SolanaWalletProvider wallets={wallets} autoConnect>
        <DedupedStandardWalletsProvider>
          <WalletModalProvider>{children}</WalletModalProvider>
        </DedupedStandardWalletsProvider>
      </SolanaWalletProvider>
    </ConnectionProvider>
  )
}
