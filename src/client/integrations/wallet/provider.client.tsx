import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { WagmiProvider } from 'wagmi'

import { WalletContext } from './context'

import { useEvmChain } from './chains/evm/useEvmChain'
import { wagmiConfig } from './chains/evm/wagmiConfig'
import { useNearChain } from './chains/near/useNearChain'
import { SolanaProvider } from './chains/solana/SolanaProvider'
import { useSolanaChain } from './chains/solana/useSolanaChain'
import {
  StellarWalletProvider,
  useStellarChain,
} from './chains/stellar/StellarWalletProvider'
import { TonProvider } from './chains/ton/TonProvider'
import { useTonChain } from './chains/ton/useTonChain'
import {
  TronWalletProvider,
  useTronChain,
} from './chains/tron/TronWalletProvider'
import {
  WebAuthnProvider,
  useWebAuthnChain,
} from './chains/webauthn/WebAuthnProvider'

import type { PropsWithChildren } from 'react'
import type {
  ChainType,
  WalletContextValue,
  WalletTransferParams,
} from './context'

export type { WebAuthnCredential } from './chains/webauthn/WebAuthnProvider'
export { useWebAuthn } from './chains/webauthn/WebAuthnProvider'

function useWalletContextValue(): WalletContextValue {
  let state: WalletContextValue['state'] = {}

  const [pendingChainType, setPendingChainType] = useState<ChainType | null>(
    null,
  )
  const pendingTimeoutRef = useRef<number | null>(null)

  const clearPending = useCallback(() => {
    setPendingChainType(null)
    if (pendingTimeoutRef.current) {
      window.clearTimeout(pendingTimeoutRef.current)
      pendingTimeoutRef.current = null
    }
  }, [])

  const markPending = useCallback((chain: ChainType) => {
    setPendingChainType(chain)
    if (pendingTimeoutRef.current) {
      window.clearTimeout(pendingTimeoutRef.current)
    }
    pendingTimeoutRef.current = window.setTimeout(() => {
      setPendingChainType(null)
      pendingTimeoutRef.current = null
    }, 20_000)
  }, [])

  const near = useNearChain()
  if (near.state) state = near.state

  const evm = useEvmChain()
  if (evm.state) state = evm.state

  const solana = useSolanaChain()
  if (solana.state) state = solana.state

  const webauthn = useWebAuthnChain()
  if (webauthn.state) state = webauthn.state

  const ton = useTonChain()
  if (ton.state) state = ton.state

  const stellar = useStellarChain()
  if (stellar.state) state = stellar.state

  const tron = useTronChain()
  if (tron.state) state = tron.state

  useEffect(() => {
    if (!pendingChainType) return
    if (state.chainType === pendingChainType && state.address) {
      clearPending()
    }
  }, [clearPending, pendingChainType, state.address, state.chainType])

  useEffect(() => {
    return () => {
      if (pendingTimeoutRef.current) {
        window.clearTimeout(pendingTimeoutRef.current)
        pendingTimeoutRef.current = null
      }
    }
  }, [])

  const isLoading = pendingChainType !== null

  const sendTransfer = useCallback(
    async (params: WalletTransferParams) => {
      const transfers = [
        near.sendNep141Transfer,
        evm.sendErc20Transfer,
        solana.sendSplTransfer,
      ] as const

      for (const handler of transfers) {
        const res = await handler(params)
        if (res) return res
      }

      throw new Error(`Unsupported transfer asset: ${params.assetId}`)
    },
    [evm.sendErc20Transfer, near.sendNep141Transfer, solana.sendSplTransfer],
  )

  return {
    isReady: true,
    async signIn(params) {
      const strategies: Record<ChainType, () => Promise<void> | void> = {
        near: () => near.connect(),
        evm: () =>
          params.connector ? evm.connect(params.connector) : undefined,
        solana: () => solana.connect(),
        webauthn: () => webauthn.connect(),
        ton: () => ton.connect(),
        stellar: () => stellar.connect(),
        tron: () => tron.connect(),
      }

      const strategy = strategies[params.id]
      markPending(params.id)
      try {
        await Promise.resolve(strategy())
      } catch {
        clearPending()
      }
      try {
        localStorage.setItem('basket:chainType', params.id)
      } catch {
        // no-op
      }
    },

    async signOut(params) {
      const strategies: Record<ChainType, () => Promise<void> | void> = {
        near: () => near.disconnect(),
        evm: () => evm.disconnectAll(),
        solana: async () => {
          await solana.disconnect()
          await evm.disconnectAll()
        },
        webauthn: () => webauthn.disconnect(),
        ton: () => ton.disconnect(),
        stellar: () => stellar.disconnect(),
        tron: () => tron.disconnect(),
      }

      clearPending()
      await Promise.resolve(strategies[params.id]())
      try {
        localStorage.removeItem('basket:chainType')
      } catch {
        // no-op
      }
    },

    connectors: evm.connectors,
    state,
    isLoading,
    sendTransfer,
  }
}

function WalletContextBridge({ children }: PropsWithChildren) {
  const value = useWalletContextValue()
  return (
    <WalletContext.Provider value={value}>{children}</WalletContext.Provider>
  )
}

export function WalletProviderClient({ children }: PropsWithChildren) {
  return (
    <WagmiProvider config={wagmiConfig}>
      <SolanaProvider>
        <StellarWalletProvider>
          <TonProvider>
            <TronWalletProvider>
              <WebAuthnProvider>
                <WalletContextBridge>{children}</WalletContextBridge>
              </WebAuthnProvider>
            </TronWalletProvider>
          </TonProvider>
        </StellarWalletProvider>
      </SolanaProvider>
    </WagmiProvider>
  )
}
