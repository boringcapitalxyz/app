import { destroyAppDbForTests } from '../../src/server/db/appDb'
import {
  acquireOrderLedgerCatchupWorkerLock,
  syncPortfolioLedgerCatchupBatch,
} from '../../src/server/services/portfolioLedgerCatchupWorker'
import { loadDotenv } from '../db/env'

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

function parsePositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name]
  if (!raw) return fallback
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback
  return Math.trunc(parsed)
}

let shouldStop = false

function setupSignalHandlers(): void {
  const stop = () => {
    shouldStop = true
  }

  process.on('SIGTERM', stop)
  process.on('SIGINT', stop)
}

async function main(): Promise<void> {
  loadDotenv()

  const accountBatchLimit = parsePositiveIntEnv(
    'ORDERS_LEDGER_CATCHUP_WORKER_ACCOUNT_BATCH_LIMIT',
    200,
  )
  const maxRowsPerAccount = parsePositiveIntEnv(
    'ORDERS_LEDGER_CATCHUP_WORKER_MAX_ROWS_PER_ACCOUNT',
    1_000,
  )
  const concurrency = parsePositiveIntEnv(
    'ORDERS_LEDGER_CATCHUP_WORKER_CONCURRENCY',
    4,
  )
  const idleSleepMs = parsePositiveIntEnv(
    'ORDERS_LEDGER_CATCHUP_WORKER_IDLE_SLEEP_MS',
    2_000,
  )
  const busySleepMs = parsePositiveIntEnv(
    'ORDERS_LEDGER_CATCHUP_WORKER_BUSY_SLEEP_MS',
    200,
  )

  const lockHandle = await acquireOrderLedgerCatchupWorkerLock()
  if (!lockHandle) {
    throw new Error(
      'Orders ledger catch-up worker lock is already held by another process',
    )
  }

  setupSignalHandlers()
  console.log(
    `[orders:ledger-catchup-worker] started (accountBatchLimit=${accountBatchLimit}, maxRowsPerAccount=${maxRowsPerAccount}, concurrency=${concurrency})`,
  )

  let accountCursor: string | null = null

  try {
    while (!shouldStop) {
      const loopStats = await syncPortfolioLedgerCatchupBatch({
        afterAccountId: accountCursor,
        accountBatchLimit,
        maxRowsPerAccount,
        concurrency,
        onAccountError: ({ intentsAccountId, error }) => {
          const reason = error instanceof Error ? error.message : String(error)
          console.error(
            `[orders:ledger-catchup-worker] failed account ${intentsAccountId}: ${reason}`,
          )
        },
      })

      if (
        loopStats.accountsScanned > 0 ||
        loopStats.inserted > 0 ||
        loopStats.failed > 0
      ) {
        console.log(
          `[orders:ledger-catchup-worker] scanned=${loopStats.accountsScanned} fetched=${loopStats.fetched} inserted=${loopStats.inserted} ok=${loopStats.succeeded} failed=${loopStats.failed}`,
        )
      }

      if (loopStats.accountsScanned === 0) {
        accountCursor = null
        await sleep(idleSleepMs)
        continue
      }

      if (loopStats.accountsScanned < accountBatchLimit) {
        accountCursor = null
        await sleep(idleSleepMs)
        continue
      }

      accountCursor = loopStats.nextAccountId
      await sleep(busySleepMs)
    }
  } finally {
    await lockHandle.release()
    await destroyAppDbForTests()
    console.log('[orders:ledger-catchup-worker] stopped')
  }
}

await main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error)
  console.error(`[orders:ledger-catchup-worker] fatal: ${message}`)
  process.exitCode = 1
})
