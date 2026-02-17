import { useEffect, useMemo, useRef, useState } from 'react'

import type { Connector } from 'wagmi'

import type { ChainType } from '@/client/integrations/wallet'

import { useAppAuth } from '@/client/integrations/auth/useAppAuth'
import { useAccount, useWallet } from '@/client/integrations/wallet'
import { useWebAuthn } from '@/client/integrations/wallet/provider.client'
import { Address } from '@/client/ui/components/Address'

import '@solana/wallet-adapter-react-ui/styles.css'

function isPasskeySupported() {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential === 'function' &&
    window.isSecureContext === true &&
    typeof navigator.credentials !== 'undefined'
  )
}

function getWalletIconSrc(connector: Connector) {
  switch (connector.id) {
    case 'walletConnect':
      return '/static/icons/wallets/wallet-connect.svg'
    case 'coinbaseWallet':
    case 'coinbaseWalletSDK':
      return '/static/icons/wallets/coinbase-wallet.svg'
    case 'metaMask':
    case 'metaMaskSDK':
      return '/static/icons/wallets/meta-mask.svg'
    default:
      return connector.icon?.trim()
  }
}

function getChainMeta(chainType: ChainType): { icon: string; label: string } {
  switch (chainType) {
    case 'near':
      return {
        icon: '/static/icons/wallets/near-wallet-selector.svg',
        label: 'NEAR Protocol',
      }
    case 'evm':
      return {
        icon: '/static/icons/wallets/wallet-connect.svg',
        label: 'EVM',
      }
    case 'solana':
      return {
        icon: '/static/icons/wallets/solana-logo-mark.svg',
        label: 'Solana',
      }
    case 'ton':
      return {
        icon: '/static/icons/wallets/ton.svg',
        label: 'TON',
      }
    case 'stellar':
      return {
        icon: '/static/icons/network/stellar.svg',
        label: 'Stellar',
      }
    case 'tron':
      return {
        icon: '/static/icons/network/tron.svg',
        label: 'Tron',
      }
    case 'webauthn':
      return {
        icon: '/static/icons/wallets/webauthn.svg',
        label: 'Passkey',
      }
  }
}

function WalletConnections() {
  const account = useAccount()
  const { state, signOut } = useWallet()

  if (!state.address || !state.chainType) return null

  const meta = getChainMeta(state.chainType)
  const isViewAs = account.mode === 'viewAs'

  return (
    <div className="flex flex-col gap-3">
      <div className="text-t9 font-bold uppercase tracking-wide text-muted">
        {isViewAs ? 'Viewing as' : 'Connected with'}
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <img src={meta.icon} alt="" className="h-8 w-8" />
          <div className="min-w-0">
            <div className="text-t11 font-bold">
              <Address
                address={state.displayAddress ?? state.address}
                copyable
                copyValue={state.address}
              />
            </div>
            <div className="text-t10 text-muted">{meta.label}</div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {isViewAs ? (
            <button
              type="button"
              className="t-btn"
              onClick={account.clearViewAs}
            >
              EXIT VIEW
            </button>
          ) : (
            <button
              type="button"
              className="t-btn"
              onClick={() => void signOut({ id: state.chainType! })}
            >
              OUT
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function AppSession() {
  const account = useAccount()
  const wallet = useWallet()
  const auth = useAppAuth()

  const isWalletConnected = Boolean(
    wallet.state.chainType && wallet.state.address,
  )

  if (account.mode === 'viewAs') {
    return (
      <div className="t-panel">
        <div className="t-panel-title">App</div>
        <div className="mt-1 text-t9 text-muted">
          Status: <span className="text-ink">READ-ONLY VIEW</span>
        </div>
        <div className="mt-2 text-t9 text-muted">
          Verification and app mutations are disabled while viewing as another
          address.
        </div>
      </div>
    )
  }

  return (
    <div className="t-panel">
      <div className="t-panel-title">App</div>

      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-t9 text-muted">
        <div>
          Status:{' '}
          <span className="text-ink">
            {auth.isLoading
              ? 'CHECKING'
              : auth.isLoggedIn
                ? 'VERIFIED'
                : 'UNVERIFIED'}
          </span>
        </div>
        {auth.session ? (
          <div className="tabular-nums">
            <Address address={auth.session.intentsUserId} />
          </div>
        ) : null}
      </div>

      {!auth.isLoggedIn && isWalletConnected ? (
        <div className="mt-2 text-t9 text-muted">
          Verify your connected wallet to create buckets.
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2">
        {!auth.isLoggedIn ? (
          <button
            type="button"
            className="t-btn t-btn-primary"
            disabled={!auth.canLoginWithWallet || auth.isLoggingIn}
            onClick={() => void auth.login().catch(() => undefined)}
          >
            VERIFY
          </button>
        ) : (
          <button
            type="button"
            className="t-btn"
            disabled={auth.isLoggingOut}
            onClick={() => void auth.logout()}
          >
            LOG OUT
          </button>
        )}
      </div>

      {!auth.isLoggedIn && isWalletConnected && !auth.canLoginWithWallet ? (
        <div className="mt-2 text-t9 text-red-700">
          App login is supported only for EVM, Solana, NEAR, and Passkey
          wallets.
        </div>
      ) : null}

      {auth.loginError ? (
        <div className="mt-2 text-t9 text-red-700">{auth.loginError}</div>
      ) : null}
    </div>
  )
}

function WebAuthnDialog() {
  const webauthn = useWebAuthn()

  useEffect(() => {
    if (!webauthn.isOpen) return

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') webauthn.close()
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [webauthn.close, webauthn.isOpen])

  if (!webauthn.isOpen) return null

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-ink/40 p-3 sm:items-center"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) webauthn.close()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Sign in with passkey"
        className="w-full max-w-md border border-ink bg-paper p-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/static/icons/wallets/webauthn.svg"
              alt=""
              className="h-10 w-10"
            />
            <div className="min-w-0">
              <div className="text-t12 font-extrabold">
                Sign in with passkey
              </div>
              <div className="text-t10 text-muted">
                Use an existing passkey or create a new one.
              </div>
            </div>
          </div>

          <button type="button" className="t-btn" onClick={webauthn.close}>
            ✕
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <button
            type="button"
            className="t-btn t-btn-primary w-full disabled:cursor-not-allowed disabled:opacity-50"
            disabled={webauthn.isSigningIn || webauthn.isCreating}
            onClick={() => void webauthn.signIn()}
          >
            {webauthn.isSigningIn ? 'CONNECTING…' : 'USE EXISTING PASSKEY'}
          </button>

          {webauthn.error ? (
            <div className="t-panel text-t10 text-red-700">
              {webauthn.error}
            </div>
          ) : null}

          <div className="flex items-center gap-3 py-1">
            <div className="h-px flex-1 bg-ink/20" />
            <div className="text-t9 font-bold text-muted">OR</div>
            <div className="h-px flex-1 bg-ink/20" />
          </div>

          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault()
              const formData = new FormData(event.currentTarget)
              const passkeyName = String(formData.get('passkeyName') ?? '')
              void webauthn.createNew(passkeyName)
            }}
          >
            <label className="block">
              <div className="text-t10 font-bold">Create new passkey</div>
              <input
                name="passkeyName"
                required
                className="t-input mt-2 w-full"
                placeholder="Passkey label (only visible to you)"
              />
            </label>

            <button
              type="submit"
              className="t-btn w-full disabled:cursor-not-allowed disabled:opacity-50"
              disabled={webauthn.isSigningIn || webauthn.isCreating}
            >
              {webauthn.isCreating ? 'CREATING…' : 'CREATE NEW PASSKEY'}
            </button>

            <div className="t-panel text-t10 text-muted">
              <span className="font-bold text-ink">
                Store your passkeys securely.
              </span>{' '}
              Losing your passkey can mean losing access permanently.
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}

function ConnectWalletInner({ openSignal }: { openSignal?: number }) {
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

        {isOpen ? (
          <div
            role="dialog"
            aria-label="Sign in"
            className="absolute right-0 z-50 mt-2 w-[min(90vw,30rem)] border border-ink bg-paper p-2"
          >
            <div className="text-t10 font-bold">
              How do you want to sign in?
            </div>
            <div className="mt-4 grid grid-cols-1 gap-2">
              <div className="text-t9 font-bold uppercase tracking-wide text-muted">
                Popular options
              </div>

              <button
                type="button"
                className={`t-btn flex w-full items-center gap-3 p-2 text-left ${isPasskeySupported() ? '' : 'opacity-60'}`}
                disabled={!isPasskeySupported()}
                onClick={() => {
                  setIsOpen(false)
                  void signIn({ id: 'webauthn' })
                }}
              >
                <img
                  src="/static/icons/wallets/webauthn.svg"
                  alt=""
                  className="h-8 w-8"
                />
                <span className="text-t11 font-bold">Passkey</span>
              </button>

              <button
                type="button"
                className="t-btn flex w-full items-center gap-3 p-2 text-left"
                onClick={() => {
                  setIsOpen(false)
                  void signIn({ id: 'near' })
                }}
              >
                <img
                  src="/static/icons/wallets/near-wallet-selector.svg"
                  alt=""
                  className="h-8 w-8"
                />
                <span className="text-t11 font-bold">NEAR Wallet</span>
              </button>

              {walletConnectConnectors.map((connector) => (
                <button
                  key={`${connector.id}:${connector.uid}`}
                  type="button"
                  className="t-btn flex w-full items-center gap-3 p-2 text-left"
                  onClick={() => {
                    setIsOpen(false)
                    void signIn({ id: 'evm', connector })
                  }}
                >
                  <img
                    src={
                      getWalletIconSrc(connector) ??
                      '/static/icons/wallets/wallet-connect.svg'
                    }
                    alt=""
                    className="h-8 w-8"
                  />
                  <span className="text-t11 font-bold">{connector.name}</span>
                </button>
              ))}

              <button
                type="button"
                className="t-btn flex w-full items-center gap-3 p-2 text-left"
                onClick={() => {
                  setIsOpen(false)
                  void signIn({ id: 'ton' })
                }}
              >
                <img
                  src="/static/icons/wallets/ton.svg"
                  alt=""
                  className="h-8 w-8"
                />
                <span className="text-t11 font-bold">TON Wallet</span>
              </button>

              <button
                type="button"
                className="t-btn flex w-full items-center gap-3 p-2 text-left"
                onClick={() => {
                  setIsOpen(false)
                  void signIn({ id: 'solana' })
                }}
              >
                <img
                  src="/static/icons/wallets/solana-logo-mark.svg"
                  alt=""
                  className="h-8 w-8"
                />
                <span className="text-t11 font-bold">Solana Wallet</span>
              </button>

              <button
                type="button"
                className="t-btn flex w-full items-center gap-3 p-2 text-left"
                onClick={() => {
                  setIsOpen(false)
                  void signIn({ id: 'stellar' })
                }}
              >
                <img
                  src="/static/icons/network/stellar.svg"
                  alt=""
                  className="h-8 w-8"
                />
                <span className="text-t11 font-bold">Stellar Wallet</span>
              </button>

              <button
                type="button"
                className="t-btn flex w-full items-center gap-3 p-2 text-left"
                onClick={() => {
                  setIsOpen(false)
                  void signIn({ id: 'tron' })
                }}
              >
                <img
                  src="/static/icons/network/tron.svg"
                  alt=""
                  className="h-8 w-8"
                />
                <span className="text-t11 font-bold">Tron Wallet</span>
              </button>

              {injectedDetectedConnectors.length ? (
                <>
                  <div className="mt-3 text-t9 font-bold uppercase tracking-wide text-muted">
                    Browser wallets
                  </div>
                  {injectedDetectedConnectors.map((connector) => (
                    <button
                      key={`${connector.id}:${connector.uid}`}
                      type="button"
                      className="t-btn flex w-full items-center gap-3 p-2 text-left"
                      onClick={() => {
                        setIsOpen(false)
                        void signIn({ id: 'evm', connector })
                      }}
                    >
                      <img
                        src={
                          getWalletIconSrc(connector) ??
                          '/static/icons/wallets/wallet-connect.svg'
                        }
                        alt=""
                        className="h-8 w-8"
                      />
                      <span className="text-t11 font-bold">
                        {connector.name}
                      </span>
                    </button>
                  ))}
                </>
              ) : null}

              {otherEvmConnectors.length ? (
                <>
                  <div className="mt-3 text-t9 font-bold uppercase tracking-wide text-muted">
                    Other EVM
                  </div>
                  {otherEvmConnectors.map((connector) => (
                    <button
                      key={`${connector.id}:${connector.uid}`}
                      type="button"
                      className="t-btn flex w-full items-center gap-3 p-2 text-left"
                      onClick={() => {
                        setIsOpen(false)
                        void signIn({ id: 'evm', connector })
                      }}
                    >
                      <img
                        src={
                          getWalletIconSrc(connector) ??
                          '/static/icons/wallets/wallet-connect.svg'
                        }
                        alt=""
                        className="h-8 w-8"
                      />
                      <span className="text-t11 font-bold">
                        {connector.name}
                      </span>
                    </button>
                  ))}
                </>
              ) : null}
            </div>
          </div>
        ) : null}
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

export default function ConnectWalletClient({
  openSignal,
}: {
  openSignal?: number
}) {
  const account = useAccount()
  const { isReady } = useWallet()
  return (
    <>
      <ConnectWalletInner openSignal={openSignal} />
      {isReady && account.mode !== 'viewAs' ? <WebAuthnDialog /> : null}
    </>
  )
}
