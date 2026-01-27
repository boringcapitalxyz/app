import { useCallback, useEffect, useMemo, useState } from 'react'

import {
  StellarWalletsKit,
  WalletNetwork,
  allowAllModules,
} from '@creit.tech/stellar-wallets-kit'

import type { PropsWithChildren } from 'react'
import type { WalletState } from '../../context'
import { createContextOrThrow } from '@/client/integrations/wallet/shared/createContextOrThrow'

type StellarWalletContextValue = {
  publicKey: string | null
  isLoading: boolean
  connect: () => Promise<void>
  disconnect: () => Promise<void>
}

const stellarSelectedWalletIdKey = 'basket:stellar:selectedWalletId'
const stellarPublicKeyKey = 'basket:stellar:publicKey'

let stellarKit: StellarWalletsKit | null = null

function getStellarKit() {
  if (!stellarKit) {
    stellarKit = new StellarWalletsKit({
      modules: allowAllModules(),
      network: WalletNetwork.PUBLIC,
      selectedWalletId:
        localStorage.getItem(stellarSelectedWalletIdKey) ?? undefined,
    })
  }
  return stellarKit
}

const StellarWalletContext = createContextOrThrow<StellarWalletContextValue>(
  'StellarWalletContext',
)

export function StellarWalletProvider({ children }: PropsWithChildren) {
  const [publicKey, setPublicKey] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  useEffect(() => {
    const cachedPublicKey = localStorage.getItem(stellarPublicKeyKey)
    if (cachedPublicKey) {
      setPublicKey(cachedPublicKey)
    }
  }, [])

  const connect = useCallback(async () => {
    setIsLoading(true)
    try {
      const kit = getStellarKit()
      const walletId = await new Promise<string>((resolve, reject) => {
        kit.openModal({
          onWalletSelected: async (option) => {
            try {
              const nextWalletId = String(option.id)
              await kit.setWallet(nextWalletId)
              resolve(nextWalletId)
            } catch (err) {
              reject(err)
            }
          },
        })
      })

      localStorage.setItem(stellarSelectedWalletIdKey, walletId)
      const { address } = await kit.getAddress()
      localStorage.setItem(stellarPublicKeyKey, address)
      setPublicKey(address)
    } finally {
      setIsLoading(false)
    }
  }, [])

  const disconnect = useCallback(async () => {
    setIsLoading(true)
    try {
      localStorage.removeItem(stellarSelectedWalletIdKey)
      localStorage.removeItem(stellarPublicKeyKey)
      setPublicKey(null)
      await getStellarKit().disconnect()
    } finally {
      setIsLoading(false)
    }
  }, [])

  const value = useMemo(
    () => ({
      publicKey,
      isLoading,
      connect,
      disconnect,
    }),
    [connect, disconnect, isLoading, publicKey],
  )

  return (
    <StellarWalletContext.Provider value={value}>
      {children}
    </StellarWalletContext.Provider>
  )
}

export function useStellarWallet() {
  return StellarWalletContext.use()
}

export function useStellarChain(): {
  state: WalletState | null
  connect: () => Promise<void>
  disconnect: () => Promise<void>
  isLoading: boolean
} {
  const stellar = useStellarWallet()
  const state = useMemo<WalletState | null>(() => {
    if (!stellar.publicKey) return null
    return {
      address: stellar.publicKey,
      displayAddress: stellar.publicKey,
      network: 'stellar:mainnet',
      chainType: 'stellar',
    }
  }, [stellar.publicKey])

  return {
    state,
    connect: stellar.connect,
    disconnect: stellar.disconnect,
    isLoading: stellar.isLoading,
  }
}
