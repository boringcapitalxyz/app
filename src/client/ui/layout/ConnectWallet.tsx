import { useEffect, useState } from 'react'
import {
  CONNECT_WALLET_OPEN_EVENT,
  getConnectWalletOpenSignal,
  requestConnectWalletOpen,
} from './connectWalletEvents'
import { useOpenSignal } from './useOpenSignal'
import type { ComponentType } from 'react'

type WalletComponent = ComponentType<{ openSignal?: number }>

export default function ConnectWallet() {
  const [Impl, setImpl] = useState<WalletComponent | null>(null)
  const { openSignal, setOpenSignal } = useOpenSignal({
    eventName: CONNECT_WALLET_OPEN_EVENT,
    getCurrentSignal: getConnectWalletOpenSignal,
  })

  useEffect(() => {
    let cancelled = false

    void import('./ConnectWallet.client').then((mod) => {
      if (cancelled) return
      setImpl(() => mod.default)
    })

    return () => {
      cancelled = true
    }
  }, [])

  if (!Impl) {
    return (
      <button
        type="button"
        className="t-btn t-btn-primary disabled:cursor-not-allowed disabled:opacity-50"
        onClick={() => {
          setOpenSignal(requestConnectWalletOpen())
        }}
      >
        SIGN IN
      </button>
    )
  }

  return <Impl openSignal={openSignal} />
}
