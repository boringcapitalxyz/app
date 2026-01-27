import { useCallback, useMemo } from 'react'

import {
  useTonConnectModal,
  useTonConnectUI,
  useTonWallet,
} from '@tonconnect/ui-react'

import type { WalletState } from '../../context'

type TonChainValue = {
  state: WalletState | null
  connect: () => void
  disconnect: () => Promise<void>
}

export function useTonChain(): TonChainValue {
  const tonWallet = useTonWallet()
  const tonConnectModal = useTonConnectModal()
  const [tonConnectUI] = useTonConnectUI()

  const state = useMemo<WalletState | null>(() => {
    if (!tonWallet) return null
    return {
      address: tonWallet.account.publicKey,
      displayAddress: tonWallet.account.address,
      network: 'ton',
      chainType: 'ton',
    }
  }, [tonWallet])

  const connect = useCallback(() => {
    tonConnectModal.open()
  }, [tonConnectModal])

  const disconnect = useCallback(async () => {
    await tonConnectUI.disconnect()
  }, [tonConnectUI])

  return { state, connect, disconnect }
}
