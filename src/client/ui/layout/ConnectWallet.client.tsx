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
import { WalletAdapterNetwork } from '@solana/wallet-adapter-base'
import {
  ConnectionProvider,
  WalletProvider as SolanaWalletProvider,
  useWallet as useSolanaWallet,
} from '@solana/wallet-adapter-react'
import {
  WalletModalProvider,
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
      preference: {
        options: 'eoaOnly',
        telemetry: false,
      },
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
    typeof window.PublicKeyCredential !== 'undefined'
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
        <WalletModalProvider>{children}</WalletModalProvider>
      </SolanaWalletProvider>
    </ConnectionProvider>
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

function useConnectWallet(): ConnectWalletActions {
  let state: WalletState = {}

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

  const isLoading =
    nearWallet.isConnecting ||
    evmWalletAccount.isConnecting ||
    evmWalletAccount.isReconnecting ||
    solanaWallet.connecting ||
    stellarWallet.isLoading ||
    tronWallet.isLoading

  return {
    async signIn(params) {
      const strategies: Record<ChainType, () => Promise<void> | void> = {
        [ChainType.Near]: () => nearWallet.connect(),
        [ChainType.Evm]: () =>
          params.connector
            ? handleSignInViaWagmi({ connector: params.connector })
            : undefined,
        [ChainType.Solana]: () => handleSignInViaSolanaSelector(),
        [ChainType.WebAuthn]: () => undefined,
        [ChainType.Ton]: () => tonConnectModal.open(),
        [ChainType.Stellar]: () => stellarWallet.connect(),
        [ChainType.Tron]: () => tronWallet.connect(),
      }

      await Promise.resolve(strategies[params.id]())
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
        [ChainType.WebAuthn]: () => undefined,
        [ChainType.Ton]: () => tonConnectUI.disconnect(),
        [ChainType.Stellar]: () => stellarWallet.disconnect(),
        [ChainType.Tron]: () => tronWallet.disconnect(),
      }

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

              {isPasskeySupported() ? (
                <button
                  type="button"
                  className="t-btn flex w-full items-center gap-3 p-2 text-left opacity-60"
                  disabled
                >
                  <img
                    src="/static/icons/wallets/webauthn.svg"
                    alt=""
                    className="h-8 w-8"
                  />
                  <span className="text-t11 font-bold">
                    Passkey (coming soon)
                  </span>
                </button>
              ) : null}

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
                  key={connector.uid}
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
                  key={connector.uid}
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
                  key={connector.uid}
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
              <ConnectWalletInner />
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
