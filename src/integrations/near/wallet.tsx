import { createContext, useContext, useEffect, useMemo, useState } from 'react'

import { INTENTS_CONTRACT_ID, NEAR_NETWORK_ID } from './constants'

import type * as NearWalletSelectorCore from '@near-wallet-selector/core'
import type { WalletSelectorModal } from '@near-wallet-selector/modal-ui'

type NearWalletContextValue = {
  isReady: boolean
  initError?: string
  accounts: Array<NearWalletSelectorCore.AccountState>
  accountId?: string
  connect: () => void
  signOut: () => Promise<void>
  signAndSendTransaction: (args: {
    receiverId: string
    actions: Array<NearWalletSelectorCore.Action>
    callbackUrl?: string
  }) => Promise<NearWalletSelectorCore.FinalExecutionOutcome | void>
  actionCreators?: typeof NearWalletSelectorCore.actionCreators
}

const NearWalletContext = createContext<NearWalletContextValue | null>(null)

export function NearWalletProvider({ children }: { children: React.ReactNode }) {
  const [selector, setSelector] = useState<NearWalletSelectorCore.WalletSelector | null>(null)
  const [modal, setModal] = useState<WalletSelectorModal | null>(null)
  const [accounts, setAccounts] = useState<Array<NearWalletSelectorCore.AccountState>>([])
  const [accountId, setAccountId] = useState<string | undefined>(undefined)
  const [actionCreators, setActionCreators] = useState<
    typeof NearWalletSelectorCore.actionCreators | undefined
  >(undefined)
  const [initError, setInitError] = useState<string | undefined>(undefined)

  useEffect(() => {
    let cancelled = false
    let subscription: { unsubscribe: () => void } | undefined

    async function init() {
      try {
        const [
          nearCore,
          { setupModal },
          { setupMyNearWallet },
          { setupMeteorWallet },
        ] = await Promise.all([
          import('@near-wallet-selector/core'),
          import('@near-wallet-selector/modal-ui'),
          import('@near-wallet-selector/my-near-wallet'),
          import('@near-wallet-selector/meteor-wallet'),
        ])

        const selectorInstance = await nearCore.setupWalletSelector({
          network: NEAR_NETWORK_ID,
          modules: [
            setupMyNearWallet(),
            setupMeteorWallet(),
          ],
        })

        const modalInstance = setupModal(selectorInstance, {
          contractId: INTENTS_CONTRACT_ID,
          theme: 'auto',
          description: 'Connect a NEAR wallet to deposit & swap via Intents.',
        })

        if (cancelled) return

        setSelector(selectorInstance)
        setModal(modalInstance)
        setActionCreators(nearCore.actionCreators)

        const syncState = (state: { accounts: Array<NearWalletSelectorCore.AccountState> }) => {
          setAccounts(state.accounts)
          setAccountId(state.accounts.find((a) => a.active)?.accountId)
        }

        syncState(selectorInstance.store.getState())

        subscription = selectorInstance.store.observable.subscribe(syncState)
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
      subscription?.unsubscribe()
    }
  }, [])

  const connect = () => {
    if (!modal) return
    modal.show()
  }

  const signOut = async () => {
    if (!selector) return
    const wallet = await selector.wallet()
    await wallet.signOut()
  }

  const signAndSendTransaction: NearWalletContextValue['signAndSendTransaction'] = async ({
    receiverId,
    actions,
    callbackUrl,
  }) => {
      if (!selector) {
        throw new Error('Wallet selector not ready')
      }

      const wallet = await selector.wallet()
      return wallet.signAndSendTransaction({
        receiverId,
        actions,
        ...(callbackUrl ? { callbackUrl } : {}),
      } as any)
    }

  const value = useMemo<NearWalletContextValue>(
    () => ({
      isReady: Boolean(selector && modal),
      initError,
      accounts,
      accountId,
      connect,
      signOut,
      signAndSendTransaction,
      actionCreators,
    }),
    [
      selector,
      modal,
      initError,
      accounts,
      accountId,
      actionCreators,
      signAndSendTransaction,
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
