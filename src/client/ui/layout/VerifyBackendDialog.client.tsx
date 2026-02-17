import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Dialog,
  DialogBackdrop,
  DialogPanel,
  DialogTitle,
} from '@headlessui/react'

import { useAppAuth } from '@/client/integrations/auth/useAppAuth'
import { useAccount, useWallet } from '@/client/integrations/wallet'
import { requestConnectWalletOpen } from '@/client/ui/layout/connectWalletEvents'
import { useOpenSignal } from '@/client/ui/layout/useOpenSignal'
import {
  VERIFY_BACKEND_OPEN_EVENT,
  getVerifyBackendOpenSignal,
  requestVerifyBackendOpen,
} from '@/client/ui/layout/verifyBackendEvents'

export default function VerifyBackendDialogClient() {
  const account = useAccount()
  const wallet = useWallet()
  const auth = useAppAuth()

  const walletKey = useMemo(() => {
    if (!wallet.state.chainType || !wallet.state.address) return null
    return `${wallet.state.chainType}:${wallet.state.address}`
  }, [wallet.state.address, wallet.state.chainType])

  const { openSignal } = useOpenSignal({
    eventName: VERIFY_BACKEND_OPEN_EVENT,
    getCurrentSignal: getVerifyBackendOpenSignal,
  })
  const [isOpen, setIsOpen] = useState(false)
  const lastOpenSignalRef = useRef<number | null>(null)
  const autoPromptedWalletKeyRef = useRef<string | null>(null)

  useEffect(() => {
    if (!openSignal) return
    if (openSignal === lastOpenSignalRef.current) return
    lastOpenSignalRef.current = openSignal
    setIsOpen(true)
  }, [openSignal])

  useEffect(() => {
    if (auth.isLoggedIn) setIsOpen(false)
  }, [auth.isLoggedIn])

  useEffect(() => {
    if (!walletKey) {
      autoPromptedWalletKeyRef.current = null
      setIsOpen(false)
      return
    }

    if (!account.canAuthenticate) return
    if (auth.isLoading || auth.isLoggedIn) return
    if (autoPromptedWalletKeyRef.current === walletKey) return

    autoPromptedWalletKeyRef.current = walletKey
    requestVerifyBackendOpen()
  }, [account.canAuthenticate, auth.isLoading, auth.isLoggedIn, walletKey])

  return (
    <Dialog
      open={isOpen}
      onClose={() => setIsOpen(false)}
      className="relative z-[95]"
    >
      <DialogBackdrop className="fixed inset-0 bg-ink/40" />
      <div className="fixed inset-0 flex w-screen items-end justify-center p-3 sm:items-center">
        <DialogPanel className="w-full max-w-md border border-ink bg-paper p-3">
          <div className="flex items-start justify-between gap-3">
            <DialogTitle className="text-t12 font-bold">
              Verification required
            </DialogTitle>
            <button
              type="button"
              className="t-btn"
              onClick={() => setIsOpen(false)}
            >
              ✕
            </button>
          </div>

          <div className="mt-3 space-y-2 text-t10">
            <div className="text-t9 text-muted">
              Verify your connected wallet with the backend to create buckets.
            </div>

            {!account.canAuthenticate ? (
              <div className="border border-ink p-2 text-t9 text-muted">
                Read-only view mode is active. Exit view mode to verify a
                connected wallet.
              </div>
            ) : null}

            {account.canAuthenticate && !auth.canLoginWithWallet ? (
              <div className="border border-ink p-2 text-t9 text-muted">
                App login is supported only for EVM, Solana, NEAR, and Passkey
                wallets.
              </div>
            ) : null}

            {auth.loginError ? (
              <div className="border border-ink p-2 text-t9 text-red-700">
                {auth.loginError}
              </div>
            ) : null}
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              className="t-btn t-btn-primary disabled:cursor-not-allowed disabled:opacity-50"
              disabled={
                !account.canAuthenticate ||
                !auth.canLoginWithWallet ||
                auth.isLoggingIn
              }
              onClick={() => void auth.login().catch(() => undefined)}
            >
              {auth.isLoggingIn ? 'VERIFYING…' : 'VERIFY'}
            </button>
            <button
              type="button"
              className="t-btn"
              onClick={() => {
                setIsOpen(false)
                requestConnectWalletOpen()
              }}
            >
              CHANGE WALLET
            </button>
          </div>
        </DialogPanel>
      </div>
    </Dialog>
  )
}
