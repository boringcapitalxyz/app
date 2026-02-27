import { destroyAppDbForTests } from '../../src/server/db/appDb'
import { syncOrderStatusFromProvider } from '../../src/server/services/orderLifecycle.status'
import {
  acquireOrderStatusWorkerLock,
  resolveOrderStatusPollDue,
  syncDueOrderStatuses,
} from '../../src/server/services/orderStatusWorker'
import { listActiveOrdersForStatusSync } from '../../src/server/store/orders'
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

function clamp(number: number, min: number, max: number): number {
  if (number < min) return min
  if (number > max) return max
  return number
}

function resolveLoopSleepMs(args: {
  orders: Awaited<ReturnType<typeof listActiveOrdersForStatusSync>>
  now: Date
  idleSleepMs: number
  maxSleepMs: number
}): number {
  if (args.orders.length === 0) return args.idleSleepMs

  let soonestDueInMs = Number.POSITIVE_INFINITY
  for (const order of args.orders) {
    const due = resolveOrderStatusPollDue({ order, now: args.now })
    if (due.due) return 200
    const remaining = Math.max(0, due.intervalMs - due.ageMs)
    if (remaining < soonestDueInMs) {
      soonestDueInMs = remaining
    }
  }

  if (!Number.isFinite(soonestDueInMs)) return args.idleSleepMs
  return clamp(Math.round(soonestDueInMs), 200, args.maxSleepMs)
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

  const batchLimit = parsePositiveIntEnv(
    'ORDERS_STATUS_WORKER_BATCH_LIMIT',
    200,
  )
  const concurrency = parsePositiveIntEnv('ORDERS_STATUS_WORKER_CONCURRENCY', 8)
  const idleSleepMs = parsePositiveIntEnv(
    'ORDERS_STATUS_WORKER_IDLE_SLEEP_MS',
    2_000,
  )
  const maxSleepMs = parsePositiveIntEnv(
    'ORDERS_STATUS_WORKER_MAX_SLEEP_MS',
    5_000,
  )

  const lockHandle = await acquireOrderStatusWorkerLock()
  if (!lockHandle) {
    throw new Error(
      'Orders status worker lock is already held by another process',
    )
  }

  setupSignalHandlers()
  console.log(
    `[orders:status-worker] started (batchLimit=${batchLimit}, concurrency=${concurrency})`,
  )

  try {
    while (!shouldStop) {
      const now = new Date()
      const activeOrders = await listActiveOrdersForStatusSync({
        limit: batchLimit,
      })

      const loopStats = await syncDueOrderStatuses({
        orders: activeOrders,
        syncOrderStatusFromProvider,
        now,
        concurrency,
        onOrderError: ({ orderId, error }) => {
          const reason = error instanceof Error ? error.message : String(error)
          console.error(
            `[orders:status-worker] failed order ${orderId}: ${reason}`,
          )
        },
      })

      if (loopStats.failed > 0 || loopStats.due > 0) {
        console.log(
          `[orders:status-worker] polled due=${loopStats.due} ok=${loopStats.succeeded} failed=${loopStats.failed} active=${activeOrders.length}`,
        )
      }

      const sleepMs = resolveLoopSleepMs({
        orders: activeOrders,
        now,
        idleSleepMs,
        maxSleepMs,
      })
      await sleep(sleepMs)
    }
  } finally {
    await lockHandle.release()
    await destroyAppDbForTests()
    console.log('[orders:status-worker] stopped')
  }
}

await main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error)
  console.error(`[orders:status-worker] fatal: ${message}`)
  process.exitCode = 1
})
