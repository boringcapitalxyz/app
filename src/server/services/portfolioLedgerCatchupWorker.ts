import { Client } from 'pg'

import { getServerEnv } from '@/server/env'
import { syncPortfolioLedger } from '@/server/services/portfolioLedgerSync'
import { listSuccessOrderAccountIdsForLedgerCatchup } from '@/server/store/orders'

export const ORDER_LEDGER_CATCHUP_WORKER_LOCK_KEY = 9_820_042

export type OrderLedgerCatchupWorkerLockHandle = {
  release: () => Promise<void>
}

export type PortfolioLedgerCatchupBatchResult = {
  accountsScanned: number
  succeeded: number
  failed: number
  fetched: number
  inserted: number
  nextAccountId: string | null
}

function toPositiveInt(value: number, fallback: number): number {
  if (!Number.isFinite(value) || value <= 0) return fallback
  return Math.trunc(value)
}

async function runWithConcurrency<T>(args: {
  items: Array<T>
  concurrency: number
  worker: (item: T) => Promise<void>
}): Promise<void> {
  if (args.items.length === 0) return

  const concurrency = Math.max(1, Math.trunc(args.concurrency))
  let nextIndex = 0

  const runners = Array.from(
    { length: Math.min(concurrency, args.items.length) },
    async () => {
      while (nextIndex < args.items.length) {
        const index = nextIndex
        nextIndex += 1
        const item = args.items[index]
        if (item === undefined) return
        await args.worker(item)
      }
    },
  )

  await Promise.all(runners)
}

function getWorkerDatabaseUrl(connectionString?: string): string {
  if (connectionString) return connectionString

  const env = getServerEnv()
  if (!env.APP_DATABASE_URL) {
    throw new Error(
      'Missing `APP_DATABASE_URL` for orders ledger catch-up worker',
    )
  }

  return env.APP_DATABASE_URL
}

export async function acquireOrderLedgerCatchupWorkerLock(args?: {
  lockKey?: number
  connectionString?: string
}): Promise<OrderLedgerCatchupWorkerLockHandle | null> {
  const lockKey = args?.lockKey ?? ORDER_LEDGER_CATCHUP_WORKER_LOCK_KEY
  const client = new Client({
    connectionString: getWorkerDatabaseUrl(args?.connectionString),
    application_name: 'bucket::orders-ledger-catchup-worker-lock',
  })
  await client.connect()

  try {
    const lockResult = await client.query<{ locked: boolean }>(
      'select pg_try_advisory_lock($1) as locked',
      [lockKey],
    )
    const acquired = lockResult.rows[0]?.locked === true
    if (!acquired) {
      await client.end()
      return null
    }
  } catch (error) {
    await client.end()
    throw error
  }

  let released = false
  return {
    release: async () => {
      if (released) return
      released = true
      try {
        await client.query('select pg_advisory_unlock($1)', [lockKey])
      } finally {
        await client.end()
      }
    },
  }
}

export async function syncPortfolioLedgerCatchupBatch(args: {
  afterAccountId?: string | null
  accountBatchLimit: number
  maxRowsPerAccount: number
  concurrency: number
  onAccountError?: (input: { intentsAccountId: string; error: unknown }) => void
}): Promise<PortfolioLedgerCatchupBatchResult> {
  const accountBatchLimit = Math.max(
    1,
    Math.min(5_000, toPositiveInt(args.accountBatchLimit, 200)),
  )
  const maxRowsPerAccount = Math.max(
    1,
    Math.min(50_000, toPositiveInt(args.maxRowsPerAccount, 1_000)),
  )
  const concurrency = Math.max(
    1,
    Math.min(64, toPositiveInt(args.concurrency, 4)),
  )

  const accountIds = await listSuccessOrderAccountIdsForLedgerCatchup({
    afterAccountId: args.afterAccountId ?? null,
    limit: accountBatchLimit,
  })

  let succeeded = 0
  let failed = 0
  let fetched = 0
  let inserted = 0

  await runWithConcurrency({
    items: accountIds,
    concurrency,
    worker: async (intentsAccountId) => {
      try {
        const result = await syncPortfolioLedger({
          intentsAccountId,
          maxRows: maxRowsPerAccount,
          skipRecentSyncCheck: true,
        })
        succeeded += 1
        fetched += result.fetched
        inserted += result.inserted
      } catch (error) {
        failed += 1
        args.onAccountError?.({ intentsAccountId, error })
      }
    },
  })

  return {
    accountsScanned: accountIds.length,
    succeeded,
    failed,
    fetched,
    inserted,
    nextAccountId: accountIds[accountIds.length - 1] ?? null,
  }
}
