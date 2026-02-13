import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { BasketCard } from './BasketCard'
import { CreateBasketDialog } from './CreateBasketDialog'

import { useAppAuth } from '@/client/integrations/auth/useAppAuth'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { requestConnectWalletOpen } from '@/client/ui/layout/connectWalletEvents'
import { requestVerifyBackendOpen } from '@/client/ui/layout/verifyBackendEvents'

export function BasketsPage() {
  const trpc = useTRPC()
  const basketsQuery = useQuery(
    trpc.baskets.listByOwner.queryOptions({
      ownerAccountId: 'system',
    }),
  )
  const wallet = useWallet()
  const auth = useAppAuth()

  const [createDialogOpenSignal, setCreateDialogOpenSignal] = useState(0)
  const [pendingCreateAfterAuth, setPendingCreateAfterAuth] = useState(false)

  useEffect(() => {
    if (!pendingCreateAfterAuth) return
    if (auth.isLoading) return

    setPendingCreateAfterAuth(false)

    if (!wallet.state.chainType || !wallet.state.address) {
      requestConnectWalletOpen()
      return
    }

    if (!auth.isLoggedIn) {
      requestVerifyBackendOpen()
      return
    }

    setCreateDialogOpenSignal((n) => n + 1)
  }, [
    auth.isLoading,
    auth.isLoggedIn,
    pendingCreateAfterAuth,
    wallet.state.address,
    wallet.state.chainType,
  ])

  return (
    <main className="mt-4">
      <h1 className="text-t12 font-bold">
        Bucket: Pick a template or{' '}
        <button
          type="button"
          className="t-link opacity-70 hover:opacity-100"
          onClick={() => {
            if (!wallet.state.chainType || !wallet.state.address) {
              requestConnectWalletOpen()
              return
            }
            if (auth.isLoading) {
              setPendingCreateAfterAuth(true)
              return
            }
            if (!auth.isLoggedIn) {
              requestVerifyBackendOpen()
              return
            }
            setCreateDialogOpenSignal((n) => n + 1)
          }}
        >
          [create]
        </button>{' '}
        yours
      </h1>

      <CreateBasketDialog openSignal={createDialogOpenSignal} />

      {basketsQuery.isLoading ? (
        <div className="mt-4 text-t10">Loading…</div>
      ) : basketsQuery.error ? (
        <div className="mt-4 t-panel text-red-700">
          {basketsQuery.error.message}
        </div>
      ) : basketsQuery.data?.length ? (
        <div className="mt-4 grid grid-cols-1 gap-3">
          {basketsQuery.data.map((basket) => (
            <BasketCard key={basket.id} basket={basket} />
          ))}
        </div>
      ) : (
        <div className="mt-4 t-panel text-t10 text-muted">No buckets yet.</div>
      )}
    </main>
  )
}
