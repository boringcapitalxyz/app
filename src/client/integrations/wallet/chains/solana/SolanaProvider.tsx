import { useMemo } from 'react'

import { WalletAdapterNetwork } from '@solana/wallet-adapter-base'
import {
  ConnectionProvider,
  WalletProvider as SolanaWalletProvider,
} from '@solana/wallet-adapter-react'
import { WalletModalProvider } from '@solana/wallet-adapter-react-ui'
import {
  PhantomWalletAdapter,
  SolflareWalletAdapter,
  WalletConnectWalletAdapter,
} from '@solana/wallet-adapter-wallets'

import type { Adapter } from '@solana/wallet-adapter-base'
import type { PropsWithChildren } from 'react'
import { WALLETCONNECT_PROJECT_ID } from '@/client/integrations/wallet/shared/walletConnect'

export function SolanaProvider({ children }: PropsWithChildren) {
  const network = WalletAdapterNetwork.Mainnet
  // Prefer clusterApiUrl but avoid importing it (Node polyfills) in this file.
  const endpoint = 'https://api.mainnet-beta.solana.com'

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
        <WalletModalProvider>{children}</WalletModalProvider>
      </SolanaWalletProvider>
    </ConnectionProvider>
  )
}
