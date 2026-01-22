import { createContext, useContext, useEffect, useMemo, useState } from 'react'

import walletConnectIconUrl from '@assets/boringlogo-s.svg?url'
import type { ConnectorAction, NearConnector } from '@hot-labs/near-connect'
import type { FinalExecutionOutcome } from '@near-js/types'

import { NEAR_NETWORK_ID } from '@/shared/near/constants'

type Account = {
  accountId: string
  publicKey?: string
}

type NearWalletContextValue = {
  isReady: boolean
  initError?: string
  accounts: Array<Account>
  accountId?: string
  connect: () => void
  signOut: () => Promise<void>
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
  const [accounts, setAccounts] = useState<Array<Account>>([])
  const [accountId, setAccountId] = useState<string | undefined>(undefined)
  const [initError, setInitError] = useState<string | undefined>(undefined)

  useEffect(() => {
    let cancelled = false
    let instance: NearConnector | null = null

    async function init() {
      try {
        const { NearConnector } = await import('@hot-labs/near-connect')

        const walletConnectProjectId = import.meta.env
          .VITE_WALLETCONNECT_PROJECT_ID as string | undefined

        const walletConnect = walletConnectProjectId
          ? import('@walletconnect/sign-client').then(
              ({ default: SignClient }) =>
                SignClient.init({
                  projectId: walletConnectProjectId,
                  metadata: {
                    name: 'Crypto Basket Builder',
                    description: 'Basket swaps via NEAR Intents',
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

        instance = new NearConnector({
          network: NEAR_NETWORK_ID,
          walletConnect,
        })

        instance.on('wallet:signIn', ({ accounts: nextAccounts }) => {
          if (cancelled) return
          setAccounts(nextAccounts)
          setAccountId(nextAccounts[0]?.accountId)
        })

        instance.on('wallet:signOut', () => {
          if (cancelled) return
          setAccounts([])
          setAccountId(undefined)
        })

        const restore = async () => {
          if (!instance) return
          try {
            const { accounts: restoredAccounts } =
              await instance.getConnectedWallet()
            if (cancelled) return
            setAccounts(restoredAccounts)
            setAccountId(restoredAccounts[0]?.accountId)
          } catch {
            // no-op
          }
        }

        if (!cancelled) {
          setConnector(instance)
          void restore()
        }
      } catch (err) {
        if (cancelled) return
        const msg = err instanceof Error ? err.message : String(err)
        setInitError(msg)
      }
    }

    if (typeof window !== 'undefined') {
      void init()
    }

    return () => {
      cancelled = true
      instance?.removeAllListeners()
    }
  }, [])

  const connect = () => {
    if (!connector) return
    void connector.connect().catch(() => {
      // user rejected or wallet failed; UI is allowed to stay disconnected
    })
  }

  const signOut = async () => {
    if (!connector) return
    try {
      await connector.disconnect()
    } catch {
      // best-effort sign out
    }
  }

  const signAndSendTransaction: NearWalletContextValue['signAndSendTransaction'] =
    async ({ receiverId, actions, signerId }) => {
      if (!connector) {
        throw new Error('Wallet connector not ready')
      }

      const wallet = await connector.wallet()
      return wallet.signAndSendTransaction({
        network: NEAR_NETWORK_ID,
        signerId: signerId ?? accountId,
        receiverId,
        actions,
      } as any)
    }

  const signAndSendTransactions: NearWalletContextValue['signAndSendTransactions'] =
    async ({ transactions, signerId }) => {
      if (!connector) {
        throw new Error('Wallet connector not ready')
      }

      const wallet = await connector.wallet()
      return wallet.signAndSendTransactions({
        network: NEAR_NETWORK_ID,
        signerId: signerId ?? accountId,
        transactions,
      } as any)
    }

  const value = useMemo<NearWalletContextValue>(
    () => ({
      isReady: Boolean(connector),
      initError,
      accounts,
      accountId,
      connect,
      signOut,
      signAndSendTransaction,
      signAndSendTransactions,
    }),
    [
      connector,
      initError,
      accounts,
      accountId,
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
