import { useEffect, useState } from 'react'
import {
  CONNECT_WALLET_OPEN_EVENT,
  getConnectWalletOpenSignal,
  requestConnectWalletOpen,
} from './connectWalletEvents'
import { useOpenSignal } from './useOpenSignal'
import type { ComponentType } from 'react'
import { useWallet } from '@/client/integrations/wallet'
import { Address } from '@/client/ui/components/Address'

type WalletComponent = ComponentType<{ openSignal?: number }>

export default function ConnectWallet() {
  const wallet = useWallet()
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
    if (wallet.state.address) {
      return (
        <button
          type="button"
          className="t-btn flex items-center gap-2 bg-[#edf5fa] disabled:cursor-wait"
          disabled
        >
          <span className="max-w-[10rem] truncate">
            <Address
              address={wallet.state.displayAddress ?? wallet.state.address}
            />
          </span>
          <span className="opacity-70">▾</span>
        </button>
      )
    }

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
