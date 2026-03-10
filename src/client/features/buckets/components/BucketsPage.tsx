import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { BucketCard } from './BucketCard'
import { CreateBucketDialog } from './CreateBucketDialog'
import { sortBucketsForDisplay } from './sortBucketsForDisplay'

import { useAppAuth } from '@/client/integrations/auth/useAppAuth'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useAccount, useWallet } from '@/client/integrations/wallet'
import { AppErrorPanel } from '@/client/ui/components/AppErrorPanel'
import { InlineLoadingIndicator } from '@/client/ui/components/InlineLoadingIndicator'
import { requestConnectWalletOpen } from '@/client/ui/layout/connectWalletEvents'

export function BucketsPage() {
  const trpc = useTRPC()
  const bucketsQuery = useQuery({
    ...trpc.buckets.listByOwner.queryOptions({
      ownerAccountId: 'system',
    }),
    refetchInterval: 60_000,
  })
  const account = useAccount()
  const wallet = useWallet()
  const auth = useAppAuth()

  const [createDialogOpenSignal, setCreateDialogOpenSignal] = useState(0)
  const [pendingCreateAfterAuth, setPendingCreateAfterAuth] = useState(false)
  const buckets = useMemo(
    () => sortBucketsForDisplay(bucketsQuery.data ?? []),
    [bucketsQuery.data],
  )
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
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="t-page-title">
            Bucket: Pick a template or{' '}
            <button
              type="button"
              className="t-link opacity-70 disabled:cursor-not-allowed disabled:opacity-40 hover:opacity-100"
              disabled={!account.canMutate}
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
          <p className="t-page-subtitle">
            Make investing boring. Diversified exposure in one click.
          </p>
        </div>
        <InlineLoadingIndicator
          isLoading={bucketsQuery.isFetching && !isInitialLoad}
        />
      </div>

      <CreateBucketDialog openSignal={createDialogOpenSignal} />

      {isInitialLoad ? (
        <div className="mt-4 text-t10">Loading…</div>
      ) : bucketsQuery.error && buckets.length === 0 ? (
        <AppErrorPanel error={bucketsQuery.error} className="mt-4" />
      ) : buckets.length ? (
        <div className="mt-4 grid auto-rows-fr grid-cols-1 gap-3 items-stretch sm:grid-cols-2">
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
