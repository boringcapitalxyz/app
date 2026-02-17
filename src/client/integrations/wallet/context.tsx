import { createContext, useContext } from 'react'

import type { Connector } from 'wagmi'

export type ChainType =
  | 'near'
  | 'evm'
  | 'solana'
  | 'ton'
  | 'stellar'
  | 'tron'
  | 'webauthn'

export type WalletState = {
  chainType?: ChainType
  network?: string
  address?: string
  displayAddress?: string
}

export type WalletTransferParams = {
  assetId: string
  to: string
  amount: string
  memo?: string
}

export type WalletTransferResult = {
  hash: string
}

export type WalletSignMessageParams =
  | {
      chainType: 'evm'
      message: string
    }
  | {
      chainType: 'near'
      message: string
      recipient: string
      nonce: Uint8Array
      callbackUrl?: string
    }
  | {
      chainType: 'solana'
      message: Uint8Array
    }
  | {
      chainType: 'webauthn'
      challenge: Uint8Array
    }

export type WalletSignMessageResult =
  | {
      chainType: 'evm'
      signature: string
    }
  | {
      chainType: 'near'
      signature: string
      publicKey: string
    }
  | {
      chainType: 'solana'
      signature: Uint8Array
    }
  | {
      chainType: 'webauthn'
      signature: {
        signature: Uint8Array
        clientDataJSON: Uint8Array
        authenticatorData: Uint8Array
      }
    }

export type WalletContextValue = {
  isReady: boolean
  state: WalletState
  statesByChain: Partial<Record<ChainType, WalletState>>
  connectors: Array<Connector>
  isLoading: boolean
  signIn: (params: { id: ChainType; connector?: Connector }) => Promise<void>
  signOut: (params: { id: ChainType }) => Promise<void>
  sendTransfer: (params: WalletTransferParams) => Promise<WalletTransferResult>
  signMessage: (
    params: WalletSignMessageParams,
  ) => Promise<WalletSignMessageResult>
}

export const WALLET_CONTEXT_FALLBACK: WalletContextValue = {
  isReady: false,
  state: {},
  statesByChain: {},
  connectors: [],
  isLoading: false,
  signIn() {
    return Promise.reject(new Error('Wallet provider not ready'))
  },
  signOut() {
    return Promise.reject(new Error('Wallet provider not ready'))
  },
  sendTransfer() {
    return Promise.reject(new Error('Wallet provider not ready'))
  },
  signMessage() {
    return Promise.reject(new Error('Wallet provider not ready'))
  },
}

export const WalletContext = createContext<WalletContextValue>(
  WALLET_CONTEXT_FALLBACK,
)

export function useConnectedWalletContext(): WalletContextValue {
  return useContext(WalletContext)
}

export function useWallet(): WalletContextValue {
  return useConnectedWalletContext()
}
