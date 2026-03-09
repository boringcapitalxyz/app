import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import walletConnectIconUrl from '@assets/boringlogo-s.svg?url'
import type {
  ConnectorAction,
  NearConnector,
  SignMessageParams,
  SignedMessage,
} from '@hot-labs/near-connect'
import type { FinalExecutionOutcome } from '@near-js/types'
import type { PresentedAppError } from '@/client/ui/state/errorPresenter'

import { clientEnv } from '@/client/env'
import {
  normalizeWalletError,
  toWalletError,
} from '@/client/integrations/wallet/appError'
import { presentAppError } from '@/client/ui/state/errorPresenter'
import { NEAR_NETWORK_ID } from '@/shared/near/constants'

type Account = {
  accountId: string
  publicKey?: string
}

type NearWalletContextValue = {
  isReady: boolean
  isConnecting: boolean
  initError?: PresentedAppError | null
  accounts: Array<Account>
  accountId?: string
  connect: () => void
  signOut: () => Promise<void>
  signMessage: (args: SignMessageParams) => Promise<SignedMessage>
  signAndSendTransaction: (args: {
    receiverId: string
    actions: Array<ConnectorAction>
    signerId?: string
  }) => Promise<FinalExecutionOutcome | void>
  signAndSendTransactions: (args: {
    transactions: Array<{
      receiverId: string
      actions: Array<ConnectorAction>
    }>
    signerId?: string
  }) => Promise<Array<FinalExecutionOutcome> | void>
}

const NearWalletContext = createContext<NearWalletContextValue | null>(null)

export function NearWalletProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const [connector, setConnector] = useState<NearConnector | null>(null)
  const connectorRef = useRef<NearConnector | null>(null)
  const initPromiseRef = useRef<Promise<NearConnector | null> | null>(null)
  const cancelledRef = useRef(false)
  const [accounts, setAccounts] = useState<Array<Account>>([])
  const [accountId, setAccountId] = useState<string | undefined>(undefined)
  const [initError, setInitError] = useState<PresentedAppError | null>(null)
  const [isConnecting, setIsConnecting] = useState(false)

  const init = useCallback(async (): Promise<NearConnector | null> => {
    if (connectorRef.current) return connectorRef.current
    if (initPromiseRef.current) return initPromiseRef.current

    const promise = (async () => {
      try {
        setInitError(null)
        const { NearConnector } = await import('@hot-labs/near-connect')

        const walletConnectProjectId = clientEnv.WALLETCONNECT_PROJECT_ID

        const walletConnect = walletConnectProjectId
          ? import('@walletconnect/sign-client').then(
              ({ default: SignClient }) =>
                SignClient.init({
                  projectId: walletConnectProjectId,
                  metadata: {
                    name: 'The Boring Capital',
                    description: 'Bucket swaps via NEAR Intents',
                    url: window.location.origin,
                    icons: [
                      new URL(
                        walletConnectIconUrl,
                        window.location.origin,
                      ).toString(),
                    ],
                  },
                }),
            )
          : undefined

        const instance = new NearConnector({
          network: NEAR_NETWORK_ID,
          walletConnect,
        })
        connectorRef.current = instance

        instance.on('wallet:signIn', ({ accounts: nextAccounts }) => {
          if (cancelledRef.current) return
          setIsConnecting(false)
          setAccounts(nextAccounts)
          setAccountId(nextAccounts[0]?.accountId)
          try {
            localStorage.setItem('bucket:chainType', 'near')
            localStorage.setItem('bucket:walletConnected', '1')
            localStorage.removeItem('bucket:chainType')
            localStorage.removeItem('bucket:walletConnected')
          } catch {
            // no-op
          }
        })

        instance.on('wallet:signOut', () => {
          if (cancelledRef.current) return
          setIsConnecting(false)
          setAccounts([])
          setAccountId(undefined)
          try {
            localStorage.removeItem('bucket:chainType')
            localStorage.removeItem('bucket:walletConnected')
            localStorage.removeItem('bucket:chainType')
            localStorage.removeItem('bucket:walletConnected')
          } catch {
            // no-op
          }
        })

        if (cancelledRef.current) {
          instance.removeAllListeners()
          return null
        }

        setConnector(instance)

        const restore = async () => {
          try {
            const { accounts: restoredAccounts } =
              await instance.getConnectedWallet()
            if (cancelledRef.current) return
            setAccounts(restoredAccounts)
            setAccountId(restoredAccounts[0]?.accountId)
            if (restoredAccounts.length > 0) {
              try {
                localStorage.setItem('bucket:walletConnected', '1')
                localStorage.removeItem('bucket:walletConnected')
              } catch {
                // no-op
              }
            }
          } catch {
            try {
              const wallet = await instance.wallet()
              const restoredAccounts = await wallet.getAccounts()
              if (cancelledRef.current) return
              setAccounts(restoredAccounts)
              setAccountId(restoredAccounts[0]?.accountId)
              if (restoredAccounts.length > 0) {
                try {
                  localStorage.setItem('bucket:walletConnected', '1')
                  localStorage.removeItem('bucket:walletConnected')
                } catch {
                  // no-op
                }
              }
            } catch {
              // no-op
            }
          }
        }

        void restore()

        return instance
      } catch (err) {
        if (cancelledRef.current) return null
        setInitError(
          presentAppError(
            normalizeWalletError(err, {
              reason: 'CONNECTOR_INIT_FAILED',
            }),
          ),
        )
        return null
      }
    })()

    initPromiseRef.current = promise
    const instance = await promise
    initPromiseRef.current = null
    if (!instance) {
      connectorRef.current = null
    }
    return instance
  }, [])

  useEffect(() => {
    connectorRef.current = connector
  }, [connector])

  useEffect(() => {
    cancelledRef.current = false

    if (typeof window !== 'undefined') {
      try {
        const legacyChainType = localStorage.getItem('bucket:chainType')
        const legacyWalletConnected = localStorage.getItem(
          'bucket:walletConnected',
        )
        if (
          legacyChainType &&
          localStorage.getItem('bucket:chainType') !== legacyChainType
        ) {
          localStorage.setItem('bucket:chainType', legacyChainType)
          localStorage.removeItem('bucket:chainType')
        }
        if (
          legacyWalletConnected &&
          localStorage.getItem('bucket:walletConnected') !==
            legacyWalletConnected
        ) {
          localStorage.setItem('bucket:walletConnected', legacyWalletConnected)
          localStorage.removeItem('bucket:walletConnected')
        }

        const shouldRestore =
          localStorage.getItem('bucket:chainType') === 'near' ||
          localStorage.getItem('bucket:walletConnected') === '1'
        if (shouldRestore) {
          void init()
        }
      } catch {
        // no-op
      }
    }

    return () => {
      cancelledRef.current = true
      setIsConnecting(false)
      connectorRef.current?.removeAllListeners()
      connectorRef.current = null
    }
  }, [init])

  const connect = () => {
    setIsConnecting(true)
    setInitError(null)
    void (async () => {
      const instance = connectorRef.current ?? (await init())
      if (!instance) return
      await instance.connect()
    })()
      .catch((err) => {
        // user rejected or wallet failed; UI is allowed to stay disconnected
        const normalized = normalizeWalletError(err, {
          reason: 'CONNECTOR_INIT_FAILED',
        })
        if (normalized.machine.reason !== 'SIGN_REJECTED') {
          setInitError(presentAppError(normalized))
        }
      })
      .finally(() => {
        if (cancelledRef.current) return
        setIsConnecting(false)
      })
  }

  const signOut = async () => {
    const instance = connectorRef.current ?? (await init())
    if (!instance) return
    try {
      await instance.disconnect()
    } catch {
      // best-effort sign out
    }
  }

  const signMessage: NearWalletContextValue['signMessage'] = async ({
    message,
    recipient,
    nonce,
    signerId,
  }) => {
    const instance = connectorRef.current
    if (!instance) {
      throw toWalletError(undefined, {
        reason: 'PROVIDER_NOT_READY',
      })
    }

    const wallet = await instance.wallet()
    try {
      return await wallet.signMessage({
        network: NEAR_NETWORK_ID,
        signerId: signerId ?? accountId,
        message,
        recipient,
        nonce,
      })
    } catch (error) {
      throw toWalletError(error, {
        reason: 'SIGN_FAILED',
      })
    }
  }

  const signAndSendTransaction: NearWalletContextValue['signAndSendTransaction'] =
    async ({ receiverId, actions, signerId }) => {
      const instance = connectorRef.current
      if (!instance) {
        throw toWalletError(undefined, {
          reason: 'PROVIDER_NOT_READY',
        })
      }

      const wallet = await instance.wallet()
      try {
        return await wallet.signAndSendTransaction({
          network: NEAR_NETWORK_ID,
          signerId: signerId ?? accountId,
          receiverId,
          actions,
        } as any)
      } catch (error) {
        throw toWalletError(error, {
          reason: 'SIGN_FAILED',
        })
      }
    }

  const signAndSendTransactions: NearWalletContextValue['signAndSendTransactions'] =
    async ({ transactions, signerId }) => {
      const instance = connectorRef.current
      if (!instance) {
        throw toWalletError(undefined, {
          reason: 'PROVIDER_NOT_READY',
        })
      }

      const wallet = await instance.wallet()
      try {
        return await wallet.signAndSendTransactions({
          network: NEAR_NETWORK_ID,
          signerId: signerId ?? accountId,
          transactions,
        } as any)
      } catch (error) {
        throw toWalletError(error, {
          reason: 'SIGN_FAILED',
        })
      }
    }

  const value = useMemo<NearWalletContextValue>(
    () => ({
      isReady: Boolean(connector),
      isConnecting,
      initError,
      accounts,
      accountId,
      connect,
      signOut,
      signMessage,
      signAndSendTransaction,
      signAndSendTransactions,
    }),
    [
      connector,
      isConnecting,
      initError,
      accounts,
      accountId,
      signMessage,
      signAndSendTransaction,
      signAndSendTransactions,
    ],
  )

  return (
    <NearWalletContext.Provider value={value}>
      {children}
    </NearWalletContext.Provider>
  )
}

export function useNearWallet() {
  const ctx = useContext(NearWalletContext)
  if (!ctx) {
    throw new Error('useNearWallet must be used within <NearWalletProvider>')
  }
  return ctx
}
