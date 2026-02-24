import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { BucketCard } from './BucketCard'
import { CreateBucketDialog } from './CreateBucketDialog'

import { useAppAuth } from '@/client/integrations/auth/useAppAuth'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { requestConnectWalletOpen } from '@/client/ui/layout/connectWalletEvents'

function formatAsOf(value: Date | string | undefined): string | null {
  if (!value) return null
  const parsed = value instanceof Date ? value : new Date(value)
  if (!Number.isFinite(parsed.getTime())) return null
  return parsed.toLocaleTimeString(undefined, {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

export function BucketsPage() {
  const trpc = useTRPC()
  const bucketsQuery = useQuery({
    ...trpc.buckets.listByOwner.queryOptions({
      ownerAccountId: 'system',
    }),
    refetchInterval: 60_000,
  })
  const wallet = useWallet()
  const auth = useAppAuth()

  const [createDialogOpenSignal, setCreateDialogOpenSignal] = useState(0)
  const [pendingCreateAfterAuth, setPendingCreateAfterAuth] = useState(false)
  const buckets = bucketsQuery.data ?? []
  const priceAsOf = formatAsOf(buckets.at(0)?.priceAsOf)
  const isInitialLoad = bucketsQuery.isPending && buckets.length === 0

  useEffect(() => {
    if (!pendingCreateAfterAuth) return
    if (auth.isLoading) return

    setPendingCreateAfterAuth(false)

    if (!wallet.state.chainType || !wallet.state.address) {
      requestConnectWalletOpen()
      return
    }

    if (!auth.isLoggedIn) {
      requestConnectWalletOpen()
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
    <main className="t-page">
      <h1 className="t-page-title">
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
              requestConnectWalletOpen()
              return
            }
            setCreateDialogOpenSignal((n) => n + 1)
          }}
        >
          create
        </button>{' '}
        yours
      </h1>

      <CreateBucketDialog openSignal={createDialogOpenSignal} />

      {priceAsOf ? (
        <div className="mt-3 text-t9 text-muted">{`Prices as of ${priceAsOf}`}</div>
      ) : null}

      {bucketsQuery.isFetching && !isInitialLoad ? (
        <div className="mt-4 text-t10 text-muted">Updating…</div>
      ) : null}

      {isInitialLoad ? (
        <div className="mt-4 text-t10">Loading…</div>
      ) : bucketsQuery.error && buckets.length === 0 ? (
        <div className="mt-4 t-panel text-red-700">
          {bucketsQuery.error.message}
        </div>
      ) : buckets.length ? (
        <div className="mt-4 grid grid-cols-1 gap-3">
          {buckets.map((bucket) => (
            <BucketCard key={bucket.id} bucket={bucket} />
          ))}
        </div>
      ) : (
        <div className="mt-4 t-panel text-t10 text-muted">No buckets yet.</div>
      )}
    </main>
  )
}
