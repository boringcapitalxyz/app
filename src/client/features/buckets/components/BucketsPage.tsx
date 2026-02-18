import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { BucketCard } from './BucketCard'
import { CreateBucketDialog } from './CreateBucketDialog'

import { useAppAuth } from '@/client/integrations/auth/useAppAuth'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { requestConnectWalletOpen } from '@/client/ui/layout/connectWalletEvents'
import { requestVerifyBackendOpen } from '@/client/ui/layout/verifyBackendEvents'

export function BucketsPage() {
  const trpc = useTRPC()
  const bucketsQuery = useQuery(
    trpc.buckets.listByOwner.queryOptions({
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

      <CreateBucketDialog openSignal={createDialogOpenSignal} />

      {bucketsQuery.isPending ? (
        <div className="mt-4 text-t10">Loading…</div>
      ) : bucketsQuery.error ? (
        <div className="mt-4 t-panel text-red-700">
          {bucketsQuery.error.message}
        </div>
      ) : bucketsQuery.data.length ? (
        <div className="mt-4 grid grid-cols-1 gap-3">
          {bucketsQuery.data.map((bucket) => (
            <BucketCard key={bucket.id} bucket={bucket} />
          ))}
        </div>
      ) : (
        <div className="mt-4 t-panel text-t10 text-muted">No buckets yet.</div>
      )}
    </main>
  )
}
