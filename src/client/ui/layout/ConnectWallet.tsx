import { useEffect, useState } from 'react'
import {
  CONNECT_WALLET_OPEN_EVENT,
  getConnectWalletOpenSignal,
  requestConnectWalletOpen,
} from './connectWalletEvents'
import type { ComponentType } from 'react'

type WalletComponent = ComponentType<{ openSignal?: number }>

export default function ConnectWallet() {
  const [Impl, setImpl] = useState<WalletComponent | null>(null)
  const [openSignal, setOpenSignal] = useState(() =>
    getConnectWalletOpenSignal(),
  )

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

  useEffect(() => {
    if (typeof window === 'undefined') return

    setOpenSignal(getConnectWalletOpenSignal())

    const onOpenRequested = (event: Event) => {
      const detail = (event as CustomEvent<number>).detail
      if (typeof detail === 'number') {
        setOpenSignal(detail)
        return
      }
      setOpenSignal((n) => n + 1)
    }

    window.addEventListener(CONNECT_WALLET_OPEN_EVENT, onOpenRequested)
    return () => {
      window.removeEventListener(CONNECT_WALLET_OPEN_EVENT, onOpenRequested)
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
