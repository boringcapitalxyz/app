import { Client } from 'pg'

import type { Order, OrderStatus } from '@/shared/domain/types'

import { getServerEnv } from '@/server/env'

const MIN_POLL_INTERVAL_MS = 2_000
const MAX_POLL_INTERVAL_MS = 15_000
const PROCESSING_RAMP_MS = 3 * 60_000
const KNOWN_DEPOSIT_TX_RAMP_MS = 6 * 60_000
const PENDING_DEPOSIT_RAMP_MS = 12 * 60_000

const PROCESSING_INITIAL_MS = MIN_POLL_INTERVAL_MS
const KNOWN_DEPOSIT_TX_INITIAL_MS = 7_000
const PENDING_DEPOSIT_INITIAL_MS = 12_500

export const ORDER_STATUS_WORKER_LOCK_KEY = 9_820_041

export type OrderStatusWorkerLockHandle = {
  release: () => Promise<void>
}

function clamp(number: number, min: number, max: number): number {
  if (number < min) return min
  if (number > max) return max
  return number
}

function backoffInterval(args: {
  ageMs: number
  initialMs: number
  rampMs: number
}): number {
  if (args.rampMs <= 0) return MAX_POLL_INTERVAL_MS

  const ageMs = Math.max(0, args.ageMs)
  const ratio = clamp(ageMs / args.rampMs, 0, 1)
  const interval =
    args.initialMs + ratio * (MAX_POLL_INTERVAL_MS - args.initialMs)
  return Math.round(clamp(interval, MIN_POLL_INTERVAL_MS, MAX_POLL_INTERVAL_MS))
}

export function resolveOrderStatusPollIntervalMs(args: {
  status: OrderStatus
  ageMs: number
}): number {
  if (args.status === 'PROCESSING') {
    return backoffInterval({
      ageMs: args.ageMs,
      initialMs: PROCESSING_INITIAL_MS,
      rampMs: PROCESSING_RAMP_MS,
    })
  }

  if (args.status === 'KNOWN_DEPOSIT_TX') {
    return backoffInterval({
      ageMs: args.ageMs,
      initialMs: KNOWN_DEPOSIT_TX_INITIAL_MS,
      rampMs: KNOWN_DEPOSIT_TX_RAMP_MS,
    })
  }

  if (args.status === 'PENDING_DEPOSIT') {
    return backoffInterval({
      ageMs: args.ageMs,
      initialMs: PENDING_DEPOSIT_INITIAL_MS,
      rampMs: PENDING_DEPOSIT_RAMP_MS,
    })
  }

  return MAX_POLL_INTERVAL_MS
}

export function resolveOrderStatusPollDue(args: {
  order: Pick<Order, 'status' | 'updatedAt'>
  now?: Date
}): {
  due: boolean
  intervalMs: number
  ageMs: number
} {
  const now = args.now ?? new Date()
  const ageMs = Math.max(0, now.getTime() - args.order.updatedAt.getTime())
  const intervalMs = resolveOrderStatusPollIntervalMs({
    status: args.order.status,
    ageMs,
  })
  return {
    due: ageMs >= intervalMs,
    intervalMs,
    ageMs,
  }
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

export async function syncDueOrderStatuses(args: {
  orders: Array<Order>
  syncOrderStatusFromProvider: (input: { orderId: string }) => Promise<Order>
  now?: Date
  concurrency: number
  onOrderError?: (input: { orderId: string; error: unknown }) => void
}): Promise<{
  considered: number
  due: number
  succeeded: number
  failed: number
}> {
  const now = args.now ?? new Date()
  const dueOrders = args.orders.filter(
    (order) => resolveOrderStatusPollDue({ order, now }).due,
  )

  let succeeded = 0
  let failed = 0

  await runWithConcurrency({
    items: dueOrders,
    concurrency: args.concurrency,
    worker: async (order) => {
      try {
        await args.syncOrderStatusFromProvider({ orderId: order.id })
        succeeded += 1
      } catch (error) {
        failed += 1
        args.onOrderError?.({ orderId: order.id, error })
      }
    },
  })

  return {
    considered: args.orders.length,
    due: dueOrders.length,
    succeeded,
    failed,
  }
}

function getWorkerDatabaseUrl(connectionString?: string): string {
  if (connectionString) return connectionString

  const env = getServerEnv()
  if (!env.APP_DATABASE_URL) {
    throw new Error('Missing `APP_DATABASE_URL` for orders status worker')
  }

  return env.APP_DATABASE_URL
}

export async function acquireOrderStatusWorkerLock(args?: {
  lockKey?: number
  connectionString?: string
}): Promise<OrderStatusWorkerLockHandle | null> {
  const lockKey = args?.lockKey ?? ORDER_STATUS_WORKER_LOCK_KEY
  const client = new Client({
    connectionString: getWorkerDatabaseUrl(args?.connectionString),
    application_name: 'bucket::orders-status-worker-lock',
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
