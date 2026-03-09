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
import {
  createWalletAppError,
  toWalletError,
} from '@/client/integrations/wallet/appError'

export type { WebAuthnCredential } from './chains/webauthn/WebAuthnProvider'
export { useWebAuthn } from './chains/webauthn/WebAuthnProvider'

const CHAIN_TYPE_STORAGE_KEY = 'bucket:chainType'
const LEGACY_CHAIN_TYPE_STORAGE_KEY = 'bucket:chainType'

function getStoredChainType(): ChainType | null {
  try {
    const stored =
      localStorage.getItem(CHAIN_TYPE_STORAGE_KEY) ??
      localStorage.getItem(LEGACY_CHAIN_TYPE_STORAGE_KEY)
    if (
      stored === 'near' ||
      stored === 'evm' ||
      stored === 'solana' ||
      stored === 'ton' ||
      stored === 'stellar' ||
      stored === 'tron' ||
      stored === 'webauthn'
    ) {
      if (localStorage.getItem(CHAIN_TYPE_STORAGE_KEY) !== stored) {
        localStorage.setItem(CHAIN_TYPE_STORAGE_KEY, stored)
        localStorage.removeItem(LEGACY_CHAIN_TYPE_STORAGE_KEY)
      }
      return stored
    }
    return null
  } catch {
    return null
  }
}

function useWalletContextValue(): WalletContextValue {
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
  const evm = useEvmChain()
  const solana = useSolanaChain()
  const webauthn = useWebAuthnChain()
  const ton = useTonChain()
  const stellar = useStellarChain()
  const tron = useTronChain()

  // Build a map of chain states for priority-based selection
  const chainStates = useMemo(() => {
    const states: Partial<Record<ChainType, WalletContextValue['state']>> = {}
    if (near.state) states.near = near.state
    if (evm.state) states.evm = evm.state
    if (solana.state) states.solana = solana.state
    if (webauthn.state) states.webauthn = webauthn.state
    if (ton.state) states.ton = ton.state
    if (stellar.state) states.stellar = stellar.state
    if (tron.state) states.tron = tron.state
    return states
  }, [
    near.state,
    evm.state,
    solana.state,
    webauthn.state,
    ton.state,
    stellar.state,
    tron.state,
  ])

  // Determine active state: prioritize the last-used chain type from localStorage
  const state = useMemo<WalletContextValue['state']>(() => {
    const preferredChain = getStoredChainType()

    // If a preferred chain is stored and connected, use it
    if (preferredChain && chainStates[preferredChain]) {
      return chainStates[preferredChain]
    }

    // Otherwise, return the first connected wallet (preserving original fallback order)
    const fallbackOrder: Array<ChainType> = [
      'near',
      'evm',
      'solana',
      'webauthn',
      'ton',
      'stellar',
      'tron',
    ]
    for (const chain of fallbackOrder) {
      if (chainStates[chain]) return chainStates[chain]
    }

    return {}
  }, [chainStates])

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

      throw toWalletError(
        createWalletAppError({
          reason: 'TRANSFER_ASSET_UNSUPPORTED',
          userMessage: `Unsupported transfer asset: ${params.assetId}`,
        }),
      )
    },
    [evm.sendErc20Transfer, near.sendNep141Transfer, solana.sendSplTransfer],
  )

  const signMessage = useCallback<WalletContextValue['signMessage']>(
    async (params) => {
      switch (params.chainType) {
        case 'evm': {
          const signature = await evm.signMessage(params.message)
          if (!signature) {
            throw toWalletError(
              createWalletAppError({
                reason: 'NOT_CONNECTED',
                userMessage: 'Connect an EVM wallet to sign this message.',
              }),
            )
          }
          return { chainType: 'evm', signature }
        }

        case 'near': {
          const { signature, publicKey } = await near.signMessage({
            message: params.message,
            recipient: params.recipient,
            nonce: params.nonce,
            callbackUrl: params.callbackUrl,
          })

          return { chainType: 'near', signature, publicKey }
        }

        case 'solana': {
          const signature = await solana.signMessage(params.message)
          if (!signature) {
            throw toWalletError(
              createWalletAppError({
                reason: 'NOT_CONNECTED',
                userMessage: 'Connect a Solana wallet to sign this message.',
              }),
            )
          }
          return { chainType: 'solana', signature }
        }

        case 'webauthn': {
          const signature = await webauthn.signMessage(params.challenge)
          return { chainType: 'webauthn', signature }
        }

        default: {
          const chainType = (params as { chainType?: string }).chainType
          throw toWalletError(
            createWalletAppError({
              reason: 'CHAIN_UNSUPPORTED',
              userMessage: `Unsupported wallet for message signing: ${chainType ?? 'unknown'}`,
            }),
          )
        }
      }
    },
    [
      evm.signMessage,
      near.signMessage,
      solana.signMessage,
      webauthn.signMessage,
    ],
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
      } catch (err) {
        console.warn(`Wallet sign-in failed for ${params.id}:`, err)
        clearPending()
      }
      try {
        localStorage.setItem(CHAIN_TYPE_STORAGE_KEY, params.id)
      } catch (err) {
        console.warn('Failed to persist chain type to localStorage:', err)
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
        localStorage.removeItem(CHAIN_TYPE_STORAGE_KEY)
      } catch (err) {
        console.warn('Failed to remove chain type from localStorage:', err)
      }
    },

    connectors: evm.connectors,
    state,
    statesByChain: chainStates,
    isLoading,
    sendTransfer,
    signMessage,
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
