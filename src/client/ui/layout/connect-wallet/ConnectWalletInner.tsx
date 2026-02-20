import { useEffect, useMemo, useRef, useState } from 'react'

import { AppSession } from './AppSession'
import { SignInMenu } from './SignInMenu'
import { WalletConnections } from './WalletConnections'
import { Address } from '@/client/ui/components/Address'
import { useAccount, useWallet } from '@/client/integrations/wallet'

export function ConnectWalletInner({ openSignal }: { openSignal?: number }) {
  const account = useAccount()
  const { isReady, state, signIn, signOut, connectors, isLoading } = useWallet()

  const [isOpen, setIsOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!openSignal) return
    setIsOpen(true)
  }, [openSignal])

  useEffect(() => {
    if (!isOpen) return

    const onPointerDown = (e: PointerEvent) => {
      const root = rootRef.current
      if (!root) return
      if (!(e.target instanceof Node)) return
      if (!root.contains(e.target)) setIsOpen(false)
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false)
    }

    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [isOpen])

  useEffect(() => {
    setIsOpen(false)
  }, [state.address])

  const walletConnectConnectors = useMemo(() => {
    return connectors.filter((c) => c.id === 'walletConnect')
  }, [connectors])

  const injectedDetectedConnectors = useMemo(() => {
    return connectors.filter(
      (c) => c.type === 'injected' && c.id !== 'injected',
    )
  }, [connectors])

  const otherEvmConnectors = useMemo(() => {
    return connectors.filter(
      (c) => c.id !== 'walletConnect' && c.type !== 'injected',
    )
  }, [connectors])

  if (!isReady || isLoading) {
    return (
      <button
        type="button"
        className="t-btn t-btn-primary disabled:cursor-not-allowed disabled:opacity-50"
        disabled
      >
        <span className="inline-flex items-center gap-2">
          <span className="size-3 animate-spin rounded-full border-2 border-paper/60 border-t-paper" />
          CONNECTING
        </span>
      </button>
    )
  }

  if (!state.address) {
    return (
      <div ref={rootRef} className="relative">
        <button
          type="button"
          className="t-btn t-btn-primary"
          onClick={() => setIsOpen((v) => !v)}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          data-testid="sign-in-button"
        >
          SIGN IN
        </button>

        <SignInMenu
          isOpen={isOpen}
          setIsOpen={setIsOpen}
          signIn={signIn}
          walletConnectConnectors={walletConnectConnectors}
          injectedDetectedConnectors={injectedDetectedConnectors}
          otherEvmConnectors={otherEvmConnectors}
        />
      </div>
    )
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        className="t-btn flex items-center gap-2"
        onClick={() => setIsOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        data-testid="account-indicator"
      >
        <span className="max-w-[10rem] truncate">
          <Address address={state.displayAddress ?? state.address} />
        </span>
        <span className="opacity-70">▾</span>
      </button>

      {isOpen ? (
        <div
          role="dialog"
          aria-label="Wallet connections"
          className="absolute right-0 z-50 mt-2 w-[min(90vw,24rem)] border border-ink bg-paper p-2"
        >
          <div className="flex flex-col gap-5">
            {account.mode === 'viewAs' ? (
              <div className="t-panel text-t9 text-muted">
                Read-only view mode is active. Exit view mode to reconnect a
                signing wallet.
              </div>
            ) : null}
            <WalletConnections />
            <AppSession />
            <div className="flex flex-wrap gap-2">
              {account.mode !== 'viewAs' &&
              state.chainType &&
              state.chainType !== 'near' ? (
                <button
                  type="button"
                  className="t-btn"
                  onClick={() => void signOut({ id: state.chainType! })}
                >
                  DISCONNECT
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
