import { useCallback, useMemo } from 'react'

import {
  WalletProvider as TronAdapterProvider,
  useWallet as useTronAdapterWallet,
} from '@tronweb3/tronwallet-adapter-react-hooks'
import { TronLinkAdapter } from '@tronweb3/tronwallet-adapter-tronlink'

import type { PropsWithChildren } from 'react'
import type { WalletState } from '../../context'
import { createContextOrThrow } from '@/client/integrations/wallet/shared/createContextOrThrow'

type TronWalletContextValue = {
  publicKey: string | null
  isLoading: boolean
  connect: () => Promise<void>
  disconnect: () => Promise<void>
}

const TronWalletContext =
  createContextOrThrow<TronWalletContextValue>('TronWalletContext')

export function TronWalletProvider({ children }: PropsWithChildren) {
  return (
    <TronAdapterProvider adapters={[new TronLinkAdapter()]} autoConnect={true}>
      <TronWalletProviderInner>{children}</TronWalletProviderInner>
    </TronAdapterProvider>
  )
}

function TronWalletProviderInner({ children }: PropsWithChildren) {
  const {
    connect,
    disconnect,
    connected,
    connecting,
    disconnecting,
    address,
    wallets,
    select,
  } = useTronAdapterWallet()

  const handleConnect = useCallback(async () => {
    if (typeof window === 'undefined') return

    const windowWithTronLink = window as unknown as { tronLink?: unknown }
    if (!windowWithTronLink.tronLink) {
      window.open(
        'https://chromewebstore.google.com/detail/tronlink/ibnejdfjmmkpcnlpebklmnkoeoihofec',
        '_blank',
      )
      return
    }

    const tronLinkWallet = wallets.find(
      (wallet) => wallet.adapter.name === 'TronLink',
    )
    if (tronLinkWallet) {
      select(tronLinkWallet.adapter.name)
      await connect()
      return
    }

    await connect()
  }, [connect, select, wallets])

  const handleDisconnect = useCallback(async () => {
    await disconnect()
  }, [disconnect])

  const value = useMemo(
    () => ({
      publicKey: connected ? address : null,
      isLoading: connecting || disconnecting,
      connect: handleConnect,
      disconnect: handleDisconnect,
    }),
    [
      address,
      connected,
      connecting,
      disconnecting,
      handleConnect,
      handleDisconnect,
    ],
  )

  return (
    <TronWalletContext.Provider value={value}>
      {children}
    </TronWalletContext.Provider>
  )
}

export function useTronWallet() {
  return TronWalletContext.use()
}

export function useTronChain(): {
  state: WalletState | null
  connect: () => Promise<void>
  disconnect: () => Promise<void>
  isLoading: boolean
} {
  const tron = useTronWallet()
  const state = useMemo<WalletState | null>(() => {
    if (!tron.publicKey) return null
    return {
      address: tron.publicKey,
      displayAddress: tron.publicKey,
      network: 'tron:mainnet',
      chainType: 'tron',
    }
  }, [tron.publicKey])

  return {
    state,
    connect: tron.connect,
    disconnect: tron.disconnect,
    isLoading: tron.isLoading,
  }
}
