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

const stellarSelectedWalletIdKey = 'bucket:stellar:selectedWalletId'
const stellarPublicKeyKey = 'bucket:stellar:publicKey'
const legacyStellarSelectedWalletIdKey = 'bucket:stellar:selectedWalletId'
const legacyStellarPublicKeyKey = 'bucket:stellar:publicKey'

function getStoredLocalStorageItem(key: string, legacyKey: string) {
  const value = localStorage.getItem(key) ?? localStorage.getItem(legacyKey)
  if (value && localStorage.getItem(key) !== value) {
    localStorage.setItem(key, value)
    localStorage.removeItem(legacyKey)
  }
  return value
}

let stellarKit: StellarWalletsKit | null = null

function getStellarKit() {
  if (!stellarKit) {
    stellarKit = new StellarWalletsKit({
      modules: allowAllModules(),
      network: WalletNetwork.PUBLIC,
      selectedWalletId:
        getStoredLocalStorageItem(
          stellarSelectedWalletIdKey,
          legacyStellarSelectedWalletIdKey,
        ) ?? undefined,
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
    const cachedPublicKey = getStoredLocalStorageItem(
      stellarPublicKeyKey,
      legacyStellarPublicKeyKey,
    )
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
      localStorage.removeItem(legacyStellarSelectedWalletIdKey)
      const { address } = await kit.getAddress()
      localStorage.setItem(stellarPublicKeyKey, address)
      localStorage.removeItem(legacyStellarPublicKeyKey)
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
      localStorage.removeItem(legacyStellarSelectedWalletIdKey)
      localStorage.removeItem(legacyStellarPublicKeyKey)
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
