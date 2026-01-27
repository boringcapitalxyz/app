import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import {
  StellarWalletsKit,
  WalletNetwork,
  allowAllModules,
} from '@creit.tech/stellar-wallets-kit'
import { base58 } from '@scure/base'
import {
  WalletAdapterNetwork,
  WalletReadyState,
} from '@solana/wallet-adapter-base'
import {
  ConnectionProvider,
  WalletProvider as SolanaWalletProvider,
  useWallet as useSolanaWallet,
} from '@solana/wallet-adapter-react'
import {
  WalletModalContext,
  useWalletModal,
} from '@solana/wallet-adapter-react-ui'
import {
  PhantomWalletAdapter,
  SolflareWalletAdapter,
  WalletConnectWalletAdapter,
} from '@solana/wallet-adapter-wallets'
import { clusterApiUrl } from '@solana/web3.js'
import {
  TonConnectUIProvider,
  useTonConnectModal,
  useTonConnectUI,
  useTonWallet,
} from '@tonconnect/ui-react'
import {
  WalletProvider as TronAdapterProvider,
  useWallet as useTronAdapterWallet,
} from '@tronweb3/tronwallet-adapter-react-hooks'
import { TronLinkAdapter } from '@tronweb3/tronwallet-adapter-tronlink'
import {
  WagmiProvider,
  createConfig,
  http,
  useAccount,
  useConnect,
  useConnections,
  useDisconnect,
} from 'wagmi'
import { mainnet } from 'wagmi/chains'
import { coinbaseWallet, injected, walletConnect } from 'wagmi/connectors'

import type { Adapter } from '@solana/wallet-adapter-base'
import type { Transaction as TransactionTron } from '@tronweb3/tronwallet-abstract-adapter'
import type { PropsWithChildren } from 'react'
import type { Connector } from 'wagmi'

import { useNearWallet } from '@/client/integrations/near/wallet'

import '@solana/wallet-adapter-react-ui/styles.css'

const WALLETCONNECT_PROJECT_ID = import.meta.env
  .VITE_WALLETCONNECT_PROJECT_ID as string | undefined

const wagmiConfig = createConfig({
  chains: [mainnet],
  connectors: [
    WALLETCONNECT_PROJECT_ID
      ? walletConnect({
          projectId: WALLETCONNECT_PROJECT_ID,
          showQrModal: true,
          customStoragePrefix: 'basket',
        })
      : null,
    coinbaseWallet({
      appName: 'Crypto Basket Builder',
      preference: 'eoaOnly',
    }),
    injected(),
  ].filter((c): c is Exclude<typeof c, null> => c !== null),
  transports: {
    [mainnet.id]: http(),
  },
})

enum ChainType {
  Near = 'near',
  Evm = 'evm',
  Solana = 'solana',
  Ton = 'ton',
  Stellar = 'stellar',
  Tron = 'tron',
  WebAuthn = 'webauthn',
}

type WalletState = {
  chainType?: ChainType
  network?: string
  address?: string
  displayAddress?: string
}

type ConnectWalletActions = {
  state: WalletState
  connectors: Array<Connector>
  isLoading: boolean
  signIn: (params: { id: ChainType; connector?: Connector }) => Promise<void>
  signOut: (params: { id: ChainType }) => Promise<void>
}

function shortAccountId(address: string) {
  if (address.length >= 34) {
    return `${address.slice(0, 4)}...${address.slice(-5)}`
  }
  return address
}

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
    case ChainType.Near:
      return {
        icon: '/static/icons/wallets/near-wallet-selector.svg',
        label: 'NEAR Protocol',
      }
    case ChainType.Evm:
      return {
        icon: '/static/icons/wallets/wallet-connect.svg',
        label: 'EVM',
      }
    case ChainType.Solana:
      return {
        icon: '/static/icons/wallets/solana-logo-mark.svg',
        label: 'Solana',
      }
    case ChainType.Ton:
      return {
        icon: '/static/icons/wallets/ton.svg',
        label: 'TON',
      }
    case ChainType.Stellar:
      return {
        icon: '/static/icons/network/stellar.svg',
        label: 'Stellar',
      }
    case ChainType.Tron:
      return {
        icon: '/static/icons/network/tron.svg',
        label: 'Tron',
      }
    case ChainType.WebAuthn:
      return {
        icon: '/static/icons/wallets/webauthn.svg',
        label: 'Passkey',
      }
  }
}

function SolanaProvider({ children }: PropsWithChildren) {
  const network = WalletAdapterNetwork.Mainnet
  const endpoint = useMemo(() => clusterApiUrl(network), [network])

  const wallets = useMemo(() => {
    const adapters: Array<Adapter> = [
      new PhantomWalletAdapter(),
      new SolflareWalletAdapter(),
    ]
    if (WALLETCONNECT_PROJECT_ID) {
      adapters.push(
        new WalletConnectWalletAdapter({
          network,
          options: { projectId: WALLETCONNECT_PROJECT_ID },
        }),
      )
    }
    return adapters
  }, [network])

  return (
    <ConnectionProvider endpoint={endpoint}>
      <SolanaWalletProvider wallets={wallets} autoConnect>
        <SolanaWalletModalProvider>{children}</SolanaWalletModalProvider>
      </SolanaWalletProvider>
    </ConnectionProvider>
  )
}

function SolanaWalletModalProvider({ children }: PropsWithChildren) {
  const [visible, setVisible] = useState(false)

  return (
    <WalletModalContext.Provider value={{ visible, setVisible }}>
      {children}
      {visible ? <SolanaWalletModal /> : null}
    </WalletModalContext.Provider>
  )
}

function SolanaWalletModal() {
  const rootRef = useRef<HTMLDivElement | null>(null)
  const { wallets, select } = useSolanaWallet()
  const { setVisible } = useWalletModal()

  const uniqueWallets = useMemo(() => {
    const byName = new Map<string, (typeof wallets)[number]>()
    for (const wallet of wallets) {
      if (!byName.has(wallet.adapter.name)) {
        byName.set(wallet.adapter.name, wallet)
      }
    }
    return Array.from(byName.values())
  }, [wallets])

  const orderedWallets = useMemo(() => {
    const installed: Array<(typeof uniqueWallets)[number]> = []
    const other: Array<(typeof uniqueWallets)[number]> = []

    for (const wallet of uniqueWallets) {
      if (wallet.readyState === WalletReadyState.Installed)
        installed.push(wallet)
      else other.push(wallet)
    }
    return [...installed, ...other]
  }, [uniqueWallets])

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const root = rootRef.current
      if (!root) return
      if (!(e.target instanceof Node)) return
      if (!root.contains(e.target)) setVisible(false)
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setVisible(false)
    }

    const originalOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = originalOverflow
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [setVisible])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4">
      <div
        ref={rootRef}
        role="dialog"
        aria-label="Connect a wallet on Solana"
        className="w-full max-w-md rounded-2xl border border-ink bg-paper p-3 shadow-[4px_4px_0_0_rgba(0,0,0,0.2)]"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="text-t10 font-bold">
            Connect a wallet on Solana to continue
          </div>
          <button
            type="button"
            className="t-btn"
            onClick={() => setVisible(false)}
          >
            ✕
          </button>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2">
          {orderedWallets.map((wallet) => {
            const isDetected = wallet.readyState === WalletReadyState.Installed
            const isSelectable =
              wallet.readyState === WalletReadyState.Installed ||
              wallet.readyState === WalletReadyState.Loadable

            const handleClick = () => {
              if (!isSelectable) {
                window.open(wallet.adapter.url, '_blank')
                return
              }
              select(wallet.adapter.name)
              setVisible(false)
            }

            return (
              <button
                key={wallet.adapter.name}
                type="button"
                className={`t-btn flex w-full items-center gap-3 p-2 text-left ${isSelectable ? '' : 'opacity-60'}`}
                onClick={handleClick}
              >
                {wallet.adapter.icon ? (
                  <img src={wallet.adapter.icon} alt="" className="h-8 w-8" />
                ) : (
                  <div className="h-8 w-8 rounded-xl bg-ink/10" />
                )}
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-t11 font-bold">
                    {wallet.adapter.name}
                  </span>
                  <span className="text-t9 text-muted">
                    {isDetected ? 'Detected' : 'Not detected'}
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

type StellarWalletContextValue = {
  publicKey: string | null
  isLoading: boolean
  connect: () => Promise<void>
  disconnect: () => Promise<void>
}

const stellarSelectedWalletIdKey = 'basket:stellar:selectedWalletId'
const stellarPublicKeyKey = 'basket:stellar:publicKey'

let stellarKit: StellarWalletsKit | null = null

function getStellarKit() {
  if (!stellarKit) {
    stellarKit = new StellarWalletsKit({
      modules: allowAllModules(),
      network: WalletNetwork.PUBLIC,
      selectedWalletId:
        localStorage.getItem(stellarSelectedWalletIdKey) ?? undefined,
    })
  }
  return stellarKit
}

const StellarWalletContext = createContextOrThrow<StellarWalletContextValue>(
  'StellarWalletContext',
)

function StellarWalletProvider({ children }: PropsWithChildren) {
  const [publicKey, setPublicKey] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  useEffect(() => {
    const cachedPublicKey = localStorage.getItem(stellarPublicKeyKey)
    if (cachedPublicKey) {
      setPublicKey(cachedPublicKey)
    }
  }, [])

  const connect = useCallback(async () => {
    setIsLoading(true)
    try {
      const kit = getStellarKit()
      const walletId = await new Promise<string>((resolve, reject) => {
        kit.openModal({
          onWalletSelected: async (option) => {
            try {
              const nextWalletId = String(option.id)
              await kit.setWallet(nextWalletId)
              resolve(nextWalletId)
            } catch (err) {
              reject(err)
            }
          },
        })
      })

      localStorage.setItem(stellarSelectedWalletIdKey, walletId)
      const { address } = await kit.getAddress()
      localStorage.setItem(stellarPublicKeyKey, address)
      setPublicKey(address)
    } finally {
      setIsLoading(false)
    }
  }, [])

  const disconnect = useCallback(async () => {
    setIsLoading(true)
    try {
      localStorage.removeItem(stellarSelectedWalletIdKey)
      localStorage.removeItem(stellarPublicKeyKey)
      setPublicKey(null)
      await getStellarKit().disconnect()
    } finally {
      setIsLoading(false)
    }
  }, [])

  const value = useMemo(
    () => ({
      publicKey,
      isLoading,
      connect,
      disconnect,
    }),
    [connect, disconnect, isLoading, publicKey],
  )

  return (
    <StellarWalletContext.Provider value={value}>
      {children}
    </StellarWalletContext.Provider>
  )
}

function useStellarWallet() {
  return StellarWalletContext.use()
}

type TronWalletContextValue = {
  publicKey: string | null
  isLoading: boolean
  connect: () => Promise<void>
  disconnect: () => Promise<void>
  sendTransaction?: (params: {
    transaction: TransactionTron
  }) => Promise<string>
}

const TronWalletContext =
  createContextOrThrow<TronWalletContextValue>('TronWalletContext')

function TronWalletProvider({ children }: PropsWithChildren) {
  return (
    <TronAdapterProvider adapters={[new TronLinkAdapter()]} autoConnect={true}>
      <TronWalletProviderInner>{children}</TronWalletProviderInner>
    </TronAdapterProvider>
  )
}

function TronWalletProviderInner({ children }: PropsWithChildren) {
  const {
    connect,
    disconnect,
    connected,
    connecting,
    disconnecting,
    address,
    wallets,
    select,
  } = useTronAdapterWallet()

  const handleConnect = useCallback(async () => {
    if (typeof window === 'undefined') return

    const windowWithTronLink = window as unknown as { tronLink?: unknown }
    if (!windowWithTronLink.tronLink) {
      window.open(
        'https://chromewebstore.google.com/detail/tronlink/ibnejdfjmmkpcnlpebklmnkoeoihofec',
        '_blank',
      )
      return
    }

    const tronLinkWallet = wallets.find(
      (wallet) => wallet.adapter.name === 'TronLink',
    )
    if (tronLinkWallet) {
      select(tronLinkWallet.adapter.name)
      await connect()
      return
    }

    await connect()
  }, [connect, select, wallets])

  const handleDisconnect = useCallback(async () => {
    await disconnect()
  }, [disconnect])

  const value = useMemo(
    () => ({
      publicKey: connected ? address : null,
      isLoading: connecting || disconnecting,
      connect: handleConnect,
      disconnect: handleDisconnect,
    }),
    [
      address,
      connected,
      connecting,
      disconnecting,
      handleConnect,
      handleDisconnect,
    ],
  )

  return (
    <TronWalletContext.Provider value={value}>
      {children}
    </TronWalletContext.Provider>
  )
}

function useTronWallet() {
  return TronWalletContext.use()
}

type WebAuthnCredential = {
  publicKey: string
  rawId: string
  hostname?: string
}

type WebAuthnContextValue = {
  credential: WebAuthnCredential | null
  isOpen: boolean
  isSigningIn: boolean
  isCreating: boolean
  error: string | null
  open: () => void
  close: () => void
  signIn: () => Promise<void>
  createNew: (passkeyName: string) => Promise<void>
  signOut: () => void
}

const webAuthnCredentialKey = 'basket:webauthn:credential'

const WebAuthnContext =
  createContextOrThrow<WebAuthnContextValue>('WebAuthnContext')

function parseStoredWebAuthnCredential(raw: string): WebAuthnCredential | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object') return null

    const candidate = parsed as Record<string, unknown>
    if (typeof candidate.rawId !== 'string') return null
    if (typeof candidate.publicKey !== 'string') return null
    return {
      rawId: candidate.rawId,
      publicKey: candidate.publicKey,
      hostname:
        typeof candidate.hostname === 'string' ? candidate.hostname : undefined,
    }
  } catch {
    return null
  }
}

function getRelayingPartyId() {
  const hostname = window.location.hostname
  const isIpv4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname)
  if (isIpv4 || hostname === 'localhost') return hostname

  const parts = hostname.split('.')
  if (parts.length < 2) return hostname
  return parts.slice(-2).join('.')
}

function WebAuthnProvider({ children }: PropsWithChildren) {
  const [credential, setCredential] = useState<WebAuthnCredential | null>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [isSigningIn, setIsSigningIn] = useState(false)
  const [isCreating, setIsCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const persistCredential = useCallback((next: WebAuthnCredential | null) => {
    try {
      if (!next) {
        localStorage.removeItem(webAuthnCredentialKey)
        return
      }
      localStorage.setItem(webAuthnCredentialKey, JSON.stringify(next))
    } catch {
      // no-op
    }
  }, [])

  useEffect(() => {
    try {
      const raw = localStorage.getItem(webAuthnCredentialKey)
      if (!raw) return
      const parsed = parseStoredWebAuthnCredential(raw)
      if (parsed) setCredential(parsed)
    } catch {
      // no-op
    }
  }, [])

  const open = useCallback(() => {
    setError(null)
    setIsOpen(true)
  }, [])

  const close = useCallback(() => {
    setIsOpen(false)
  }, [])

  const signOut = useCallback(() => {
    setCredential(null)
    persistCredential(null)
  }, [persistCredential])

  const signIn = useCallback(async () => {
    if (!isPasskeySupported()) {
      setError(
        'Passkeys require HTTPS (or localhost) and a compatible browser.',
      )
      return
    }

    setError(null)
    setIsSigningIn(true)
    try {
      const rpId = getRelayingPartyId()
      const assertion = await navigator.credentials.get({
        publicKey: {
          rpId,
          challenge: crypto.getRandomValues(new Uint8Array(32)),
          allowCredentials: [],
          timeout: 60_000,
        },
      })

      if (!assertion || assertion.type !== 'public-key') {
        throw new Error('No passkey selected')
      }

      const pkCredential = assertion as PublicKeyCredential
      const rawId = base58.encode(new Uint8Array(pkCredential.rawId))

      const next: WebAuthnCredential = {
        rawId,
        publicKey: rawId,
        hostname: rpId,
      }

      setCredential(next)
      persistCredential(next)
      setIsOpen(false)
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setIsOpen(false)
        return
      }
      const msg = err instanceof Error ? err.message : String(err)
      setError(msg)
    } finally {
      setIsSigningIn(false)
    }
  }, [persistCredential])

  const createNew = useCallback(
    async (passkeyName: string) => {
      if (!isPasskeySupported()) {
        setError(
          'Passkeys require HTTPS (or localhost) and a compatible browser.',
        )
        return
      }

      setError(null)
      setIsCreating(true)
      try {
        const formattedDate = new Date().toLocaleString(undefined, {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        })

        const finalPasskeyName =
          passkeyName.trim() === '' ? `User ${formattedDate}` : passkeyName

        const rpId = getRelayingPartyId()
        const registration = await navigator.credentials.create({
          publicKey: {
            challenge: crypto.getRandomValues(new Uint8Array(32)),
            rp: { name: 'Crypto Basket Builder', id: rpId },
            user: {
              id: crypto.getRandomValues(new Uint8Array(32)),
              name: finalPasskeyName,
              displayName: finalPasskeyName,
            },
            pubKeyCredParams: [
              { type: 'public-key', alg: -8 },
              { type: 'public-key', alg: -7 },
            ],
            authenticatorSelection: {
              requireResidentKey: true,
              residentKey: 'required',
              userVerification: 'preferred',
            },
            timeout: 60_000,
            attestation: 'none',
          },
        })

        if (!registration || registration.type !== 'public-key') {
          throw new Error('Invalid passkey registration')
        }

        const pkCredential = registration as PublicKeyCredential
        const rawId = base58.encode(new Uint8Array(pkCredential.rawId))

        const next: WebAuthnCredential = {
          rawId,
          publicKey: rawId,
          hostname: rpId,
        }

        setCredential(next)
        persistCredential(next)
        setIsOpen(false)
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          setIsOpen(false)
          return
        }
        const msg = err instanceof Error ? err.message : String(err)
        setError(msg)
      } finally {
        setIsCreating(false)
      }
    },
    [persistCredential],
  )

  const value = useMemo(
    () => ({
      credential,
      isOpen,
      isSigningIn,
      isCreating,
      error,
      open,
      close,
      signIn,
      createNew,
      signOut,
    }),
    [
      credential,
      isCreating,
      isOpen,
      isSigningIn,
      close,
      createNew,
      error,
      open,
      signIn,
      signOut,
    ],
  )

  return (
    <WebAuthnContext.Provider value={value}>
      {children}
    </WebAuthnContext.Provider>
  )
}

function useWebAuthn() {
  return WebAuthnContext.use()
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
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/40 p-3 sm:items-center"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) webauthn.close()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Sign in with passkey"
        className="w-full max-w-md rounded-2xl border border-ink bg-paper p-4 shadow-[4px_4px_0_0_rgba(0,0,0,0.2)]"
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

function useConnectWallet(): ConnectWalletActions {
  let state: WalletState = {}

  const [pendingChainType, setPendingChainType] = useState<ChainType | null>(
    null,
  )
  const pendingTimeoutRef = useRef<number | null>(null)
  const clearPending = useCallback(() => {
    setPendingChainType(null)
    if (pendingTimeoutRef.current) {
      window.clearTimeout(pendingTimeoutRef.current)
      pendingTimeoutRef.current = null
    }
  }, [])
  const markPending = useCallback((chain: ChainType) => {
    setPendingChainType(chain)
    if (pendingTimeoutRef.current) {
      window.clearTimeout(pendingTimeoutRef.current)
    }
    pendingTimeoutRef.current = window.setTimeout(() => {
      setPendingChainType(null)
      pendingTimeoutRef.current = null
    }, 20_000)
  }, [])

  const nearWallet = useNearWallet()
  if (nearWallet.accountId) {
    state = {
      address: nearWallet.accountId,
      displayAddress: nearWallet.accountId,
      network: 'near:mainnet',
      chainType: ChainType.Near,
    }
  }

  const evmWalletConnect = useConnect()
  const evmWalletDisconnect = useDisconnect()
  const evmWalletAccount = useAccount()
  const evmWalletConnections = useConnections()

  const handleSignInViaWagmi = async ({
    connector,
  }: {
    connector: Connector
  }): Promise<void> => {
    await evmWalletConnect.connectAsync({ connector })
  }

  const handleSignOutViaWagmi = async () => {
    const disconnects = evmWalletConnections.map(({ connector }) => {
      return evmWalletDisconnect.disconnectAsync({ connector })
    })
    await Promise.all(disconnects)
  }

  if (evmWalletAccount.address && evmWalletAccount.chainId) {
    state = {
      address: evmWalletAccount.address,
      displayAddress: evmWalletAccount.address,
      network: evmWalletAccount.chainId
        ? `eth:${evmWalletAccount.chainId}`
        : 'eth',
      chainType: ChainType.Evm,
    }
  }

  const { setVisible } = useWalletModal()
  const solanaWallet = useSolanaWallet()

  const handleSignInViaSolanaSelector = () => {
    setVisible(true)
  }

  const handleSignOutViaSolanaSelector = async () => {
    await solanaWallet.disconnect()
    await handleSignOutViaWagmi()
  }

  if (solanaWallet.publicKey) {
    const address = solanaWallet.publicKey.toBase58()
    state = {
      address,
      displayAddress: address,
      network: 'sol:mainnet',
      chainType: ChainType.Solana,
    }
  }

  const webauthn = useWebAuthn()
  if (webauthn.credential) {
    state = {
      address: webauthn.credential.publicKey,
      displayAddress: webauthn.credential.publicKey,
      chainType: ChainType.WebAuthn,
    }
  }

  const tonWallet = useTonWallet()
  const tonConnectModal = useTonConnectModal()
  const [tonConnectUI] = useTonConnectUI()

  if (tonWallet) {
    state = {
      address: tonWallet.account.publicKey,
      displayAddress: tonWallet.account.address,
      network: 'ton',
      chainType: ChainType.Ton,
    }
  }

  const stellarWallet = useStellarWallet()
  if (stellarWallet.publicKey) {
    state = {
      address: stellarWallet.publicKey,
      displayAddress: stellarWallet.publicKey,
      network: 'stellar:mainnet',
      chainType: ChainType.Stellar,
    }
  }

  const tronWallet = useTronWallet()
  if (tronWallet.publicKey) {
    state = {
      address: tronWallet.publicKey,
      displayAddress: tronWallet.publicKey,
      network: 'tron:mainnet',
      chainType: ChainType.Tron,
    }
  }

  useEffect(() => {
    if (!pendingChainType) return
    if (state.chainType === pendingChainType && state.address) {
      clearPending()
    }
  }, [clearPending, pendingChainType, state.address, state.chainType])

  useEffect(() => {
    return () => {
      if (pendingTimeoutRef.current) {
        window.clearTimeout(pendingTimeoutRef.current)
        pendingTimeoutRef.current = null
      }
    }
  }, [])

  const isLoading = pendingChainType !== null

  return {
    async signIn(params) {
      const strategies: Record<ChainType, () => Promise<void> | void> = {
        [ChainType.Near]: () => nearWallet.connect(),
        [ChainType.Evm]: () =>
          params.connector
            ? handleSignInViaWagmi({ connector: params.connector })
            : undefined,
        [ChainType.Solana]: () => handleSignInViaSolanaSelector(),
        [ChainType.WebAuthn]: () => webauthn.open(),
        [ChainType.Ton]: () => tonConnectModal.open(),
        [ChainType.Stellar]: () => stellarWallet.connect(),
        [ChainType.Tron]: () => tronWallet.connect(),
      }

      const strategy = strategies[params.id]
      markPending(params.id)
      try {
        await Promise.resolve(strategy())
      } catch {
        clearPending()
      }
      try {
        localStorage.setItem('basket:chainType', params.id)
      } catch {
        // no-op
      }
    },

    async signOut(params) {
      const strategies: Record<ChainType, () => Promise<void> | void> = {
        [ChainType.Near]: () => nearWallet.signOut(),
        [ChainType.Evm]: () => handleSignOutViaWagmi(),
        [ChainType.Solana]: () => handleSignOutViaSolanaSelector(),
        [ChainType.WebAuthn]: () => webauthn.signOut(),
        [ChainType.Ton]: () => tonConnectUI.disconnect(),
        [ChainType.Stellar]: () => stellarWallet.disconnect(),
        [ChainType.Tron]: () => tronWallet.disconnect(),
      }

      clearPending()
      await Promise.resolve(strategies[params.id]())
      try {
        localStorage.removeItem('basket:chainType')
      } catch {
        // no-op
      }
    },

    connectors: evmWalletConnect.connectors as Array<Connector>,
    state,
    isLoading,
  }
}

function WalletConnections() {
  const { state, signOut } = useConnectWallet()
  const [copied, setCopied] = useState(false)
  const copyTimeoutRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) {
        window.clearTimeout(copyTimeoutRef.current)
      }
    }
  }, [])

  if (!state.address || !state.chainType) return null

  const meta = getChainMeta(state.chainType)

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(state.address ?? '')
      setCopied(true)
      if (copyTimeoutRef.current) {
        window.clearTimeout(copyTimeoutRef.current)
      }
      copyTimeoutRef.current = window.setTimeout(() => {
        setCopied(false)
      }, 1200)
    } catch {
      // no-op
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="text-t9 font-bold uppercase tracking-wide text-muted">
        Connected with
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <img src={meta.icon} alt="" className="h-8 w-8" />
          <div className="min-w-0">
            <div className="truncate text-t11 font-bold">
              {shortAccountId(state.displayAddress ?? state.address)}
            </div>
            <div className="text-t10 text-muted">{meta.label}</div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            className="t-btn"
            onClick={() => void handleCopy()}
            title={copied ? 'Copied' : 'Copy address'}
          >
            {copied ? 'COPIED' : 'COPY'}
          </button>
          <button
            type="button"
            className="t-btn"
            onClick={() => void signOut({ id: state.chainType! })}
          >
            OUT
          </button>
        </div>
      </div>
    </div>
  )
}

function ConnectWalletInner() {
  const { state, signIn, signOut, connectors, isLoading } = useConnectWallet()

  const [isOpen, setIsOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)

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

  if (isLoading) {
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
            className="absolute right-0 z-50 mt-2 w-[min(90vw,30rem)] rounded-2xl border border-ink bg-paper p-2 shadow-[4px_4px_0_0_rgba(0,0,0,0.2)]"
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
                  void signIn({ id: ChainType.WebAuthn })
                }}
              >
                <img
                  src="/static/icons/wallets/webauthn.svg"
                  alt=""
                  className="h-8 w-8"
                />
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-t11 font-bold">Passkey</span>
                  {!isPasskeySupported() ? (
                    <span className="text-t9 text-muted">
                      Requires HTTPS/localhost
                    </span>
                  ) : null}
                </div>
              </button>

              <button
                type="button"
                className="t-btn flex w-full items-center gap-3 p-2 text-left"
                onClick={() => {
                  setIsOpen(false)
                  void signIn({ id: ChainType.Near })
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
                    void signIn({ id: ChainType.Evm, connector })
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

              {injectedDetectedConnectors.map((connector) => (
                <button
                  key={`${connector.id}:${connector.uid}`}
                  type="button"
                  className="t-btn flex w-full items-center gap-3 p-2 text-left"
                  onClick={() => {
                    setIsOpen(false)
                    void signIn({ id: ChainType.Evm, connector })
                  }}
                >
                  <img
                    src={
                      getWalletIconSrc(connector) ??
                      '/static/icons/wallets/meta-mask.svg'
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
                  void signIn({ id: ChainType.Ton })
                }}
              >
                <img
                  src="/static/icons/wallets/ton.svg"
                  alt=""
                  className="h-8 w-8"
                />
                <span className="text-t11 font-bold">TON</span>
              </button>

              <div className="text-t9 font-bold uppercase tracking-wide text-muted">
                Other options
              </div>

              <button
                type="button"
                className="t-btn flex w-full items-center gap-3 p-2 text-left"
                onClick={() => {
                  setIsOpen(false)
                  void signIn({ id: ChainType.Solana })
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
                  void signIn({ id: ChainType.Stellar })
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
                  void signIn({ id: ChainType.Tron })
                }}
              >
                <img
                  src="/static/icons/network/tron.svg"
                  alt=""
                  className="h-8 w-8"
                />
                <span className="text-t11 font-bold">Tron Wallet</span>
              </button>

              {otherEvmConnectors.map((connector) => (
                <button
                  key={`${connector.id}:${connector.uid}`}
                  type="button"
                  className="t-btn flex w-full items-center gap-3 p-2 text-left"
                  onClick={() => {
                    setIsOpen(false)
                    void signIn({ id: ChainType.Evm, connector })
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
          {shortAccountId(state.displayAddress ?? state.address)}
        </span>
        <span className="opacity-70">▾</span>
      </button>

      {isOpen ? (
        <div
          role="dialog"
          aria-label="Wallet connections"
          className="absolute right-0 z-50 mt-2 w-[min(90vw,24rem)] rounded-2xl border border-ink bg-paper p-2 shadow-[4px_4px_0_0_rgba(0,0,0,0.2)]"
        >
          <div className="flex flex-col gap-5">
            <WalletConnections />
            <div className="flex flex-wrap gap-2">
              {state.chainType !== ChainType.Near ? (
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

export default function ConnectWalletClient() {
  const manifestUrl = useMemo(() => {
    if (import.meta.env.DEV) {
      return 'https://ton-connect.github.io/demo-dapp-with-wallet/tonconnect-manifest.json'
    }
    return new URL(
      '/tonconnect-manifest.json',
      window.location.origin,
    ).toString()
  }, [])

  return (
    <WagmiProvider config={wagmiConfig}>
      <SolanaProvider>
        <StellarWalletProvider>
          <TonConnectUIProvider manifestUrl={manifestUrl}>
            <TronWalletProvider>
              <WebAuthnProvider>
                <ConnectWalletInner />
                <WebAuthnDialog />
              </WebAuthnProvider>
            </TronWalletProvider>
          </TonConnectUIProvider>
        </StellarWalletProvider>
      </SolanaProvider>
    </WagmiProvider>
  )
}

function createContextOrThrow<TValue>(name: string) {
  const ctx = createContext<TValue | null>(null)
  return {
    Provider: ctx.Provider,
    use() {
      const value = useContext(ctx)
      if (!value) {
        throw new Error(`${name}.use must be used within a provider`)
      }
      return value
    },
  }
}
