import { useCallback, useEffect, useMemo, useState } from 'react'

import {
  SUPPORTED_SIGNER_TYPES,
  isSupportedSignerType,
} from './basketOrderPanelShared'

import type { SupportedFundingWalletType } from '@/client/features/orders/types'
import type { WalletContextValue } from '@/client/integrations/wallet/context'
import { useAccount } from '@/client/integrations/wallet'

const SIGNER_STORAGE_KEY = 'boringcompany:orderSigner'

type SignerAddresses = Record<SupportedFundingWalletType, string | null>

type UseBasketOrderSignerResult = {
  connectedSigners: Array<SupportedFundingWalletType>
  isExecutionWalletConnected: boolean
  signerChainType: SupportedFundingWalletType | null
  signerWalletState: WalletContextValue['state'] | null
  signerAddress: string | null
  signerDisplayAddress: string | null
  setSignerPreferenceSafe: (next: SupportedFundingWalletType) => void
}

function buildSignerAddresses(wallet: WalletContextValue): SignerAddresses {
  return {
    near: wallet.statesByChain.near?.address ?? null,
    evm: wallet.statesByChain.evm?.address ?? null,
    solana: wallet.statesByChain.solana?.address ?? null,
    webauthn: wallet.statesByChain.webauthn?.address ?? null,
  }
}

function resolveSignerChainType(args: {
  signerAddresses: SignerAddresses
  signerPreference: SupportedFundingWalletType | null
  activeChainType: unknown
}): SupportedFundingWalletType | null {
  const { signerAddresses, signerPreference, activeChainType } = args

  const candidates: Array<unknown> = [
    signerPreference,
    activeChainType,
    ...SUPPORTED_SIGNER_TYPES,
  ]

  for (const candidate of candidates) {
    if (!isSupportedSignerType(candidate)) continue
    if (signerAddresses[candidate]) return candidate
  }

  return null
}

export function useBasketOrderSigner(
  wallet: WalletContextValue,
): UseBasketOrderSignerResult {
  const account = useAccount()

  const signerAddresses = useMemo(
    () => buildSignerAddresses(wallet),
    [
      wallet.statesByChain.near?.address,
      wallet.statesByChain.evm?.address,
      wallet.statesByChain.solana?.address,
      wallet.statesByChain.webauthn?.address,
    ],
  )

  const connectedSigners = useMemo(() => {
    return SUPPORTED_SIGNER_TYPES.filter((type) =>
      Boolean(signerAddresses[type]),
    )
  }, [signerAddresses])

  const [signerPreference, setSignerPreference] =
    useState<SupportedFundingWalletType | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined') return

    try {
      const stored = localStorage.getItem(SIGNER_STORAGE_KEY)
      if (isSupportedSignerType(stored)) {
        setSignerPreference(stored)
      }
    } catch {
      // no-op
    }
  }, [])

  const setSignerPreferenceSafe = useCallback(
    (next: SupportedFundingWalletType) => {
      setSignerPreference(next)
      try {
        localStorage.setItem(SIGNER_STORAGE_KEY, next)
      } catch {
        // no-op
      }
    },
    [],
  )

  const signerChainType = useMemo(() => {
    return resolveSignerChainType({
      signerAddresses,
      signerPreference,
      activeChainType: wallet.state.chainType,
    })
  }, [signerAddresses, signerPreference, wallet.state.chainType])

  const signerWalletState = useMemo(() => {
    if (!signerChainType) return null
    return wallet.statesByChain[signerChainType] ?? null
  }, [signerChainType, wallet.statesByChain])

  const signerAddress = signerChainType
    ? signerAddresses[signerChainType]
    : null

  if (!account.canSign) {
    return {
      connectedSigners: [],
      isExecutionWalletConnected: false,
      signerChainType: null,
      signerWalletState: null,
      signerAddress: null,
      signerDisplayAddress: null,
      setSignerPreferenceSafe,
    }
  }

  const signerDisplayAddress =
    signerWalletState?.displayAddress ?? signerWalletState?.address ?? null

  return {
    connectedSigners,
    isExecutionWalletConnected: connectedSigners.length > 0,
    signerChainType,
    signerWalletState,
    signerAddress,
    signerDisplayAddress,
    setSignerPreferenceSafe,
  }
}
