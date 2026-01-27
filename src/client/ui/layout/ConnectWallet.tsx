import { useEffect, useState } from 'react'
import type { ComponentType } from 'react'

type WalletComponent = ComponentType<Record<string, never>>

export default function ConnectWallet() {
  const [Impl, setImpl] = useState<WalletComponent | null>(null)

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
      >
        SIGN IN
      </button>
    )
  }

  return <Impl />
}
