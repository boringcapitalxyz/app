// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../scripts/db/testDb'

import type { Order, OrderStatus } from '@/shared/domain/types'

import {
  acquireOrderStatusWorkerLock,
  resolveOrderStatusPollDue,
  resolveOrderStatusPollIntervalMs,
  syncDueOrderStatuses,
} from '@/server/services/orderStatusWorker'

function buildOrder(args: {
  orderId: string
  status: OrderStatus
  updatedAt: Date
}): Order {
  return {
    id: args.orderId,
    investmentId: `investment-${args.orderId}`,
    bucketId: 'left-curve',
    createdAt: args.updatedAt,
    updatedAt: args.updatedAt,
    status: args.status,
    intentsAccountId: 'worker-test.near',
    quote: {
      bucketId: 'left-curve',
      fundingTokenId: 'nep141:usdt.tether-token.near',
      kind: 'INVEST',
      spendAmount: '1',
      slippageBps: 50,
      legs: [
        {
          assetId: 'nep141:btc.omft.near',
          weightBps: 10_000,
          spendAmount: '1',
          minOutAmount: '100',
        },
      ],
      disclaimer: 'worker test',
    },
    swapLegs: [
      {
        destinationAssetId: 'nep141:btc.omft.near',
        depositAddress: 'deposit.worker.near',
        depositType: 'INTENTS',
        fundingTokenId: 'nep141:usdt.tether-token.near',
        amountIn: '1000000',
        amountInFormatted: '1',
        minAmountOut: '100',
        amountOutFormatted: '0.000123',
        status: args.status,
      },
    ],
  }
}

describe('orderStatusWorker cadence helpers', () => {
  it('enforces adaptive interval bounds across statuses and ages', () => {
    const processingNow = resolveOrderStatusPollIntervalMs({
      status: 'PROCESSING',
      ageMs: 0,
    })
    const processingOld = resolveOrderStatusPollIntervalMs({
      status: 'PROCESSING',
      ageMs: 60 * 60_000,
    })
    const knownNow = resolveOrderStatusPollIntervalMs({
      status: 'KNOWN_DEPOSIT_TX',
      ageMs: 0,
    })
    const pendingNow = resolveOrderStatusPollIntervalMs({
      status: 'PENDING_DEPOSIT',
      ageMs: 0,
    })

    expect(processingNow).toBe(2_000)
    expect(processingOld).toBe(15_000)
    expect(knownNow).toBeGreaterThan(processingNow)
    expect(knownNow).toBeLessThan(15_000)
    expect(pendingNow).toBeGreaterThan(10_000)
    expect(pendingNow).toBeLessThanOrEqual(15_000)
  })

  it('marks due based on computed interval and order age', () => {
    const now = new Date('2026-01-01T00:00:10.000Z')

    const notDue = resolveOrderStatusPollDue({
      order: buildOrder({
        orderId: 'due-test-1',
        status: 'PROCESSING',
        updatedAt: new Date('2026-01-01T00:00:09.000Z'),
      }),
      now,
    })
    expect(notDue.due).toBe(false)

    const due = resolveOrderStatusPollDue({
      order: buildOrder({
        orderId: 'due-test-2',
        status: 'PROCESSING',
        updatedAt: new Date('2026-01-01T00:00:05.000Z'),
      }),
      now,
    })
    expect(due.due).toBe(true)
  })
})

describe('orderStatusWorker batch sync', () => {
  it('isolates per-order failures and continues syncing remaining due orders', async () => {
    const now = new Date('2026-01-01T00:00:30.000Z')
    const orders = [
      buildOrder({
        orderId: 'worker-order-a',
        status: 'PROCESSING',
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      }),
      buildOrder({
        orderId: 'worker-order-b',
        status: 'KNOWN_DEPOSIT_TX',
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      }),
      buildOrder({
        orderId: 'worker-order-c',
        status: 'PENDING_DEPOSIT',
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      }),
    ]

    const seen: Array<string> = []
    const syncMock = vi.fn(({ orderId }: { orderId: string }) => {
      seen.push(orderId)
      if (orderId === 'worker-order-b') {
        return Promise.reject(new Error('provider unavailable'))
      }
      const order = orders.find((candidate) => candidate.id === orderId)
      if (!order) {
        return Promise.reject(new Error(`Unknown order: ${orderId}`))
      }
      return Promise.resolve(order)
    })

    const result = await syncDueOrderStatuses({
      orders,
      syncOrderStatusFromProvider: syncMock,
      now,
      concurrency: 2,
    })

    expect(result.considered).toBe(3)
    expect(result.due).toBe(3)
    expect(result.succeeded).toBe(2)
    expect(result.failed).toBe(1)
    expect(new Set(seen)).toEqual(
      new Set(['worker-order-a', 'worker-order-b', 'worker-order-c']),
    )
  })
})

describe('orderStatusWorker advisory lock', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({
      prefix: 'bucket_vitest_status_worker_lock',
    })
    process.env.APP_DATABASE_URL = db.databaseUrl
    const { resetServerEnvForTests } = await import('@/server/env')
    resetServerEnvForTests()
  })

  afterAll(async () => {
    await dropDatabase(db)
  })

  it('prevents a second worker instance from acquiring the same lock', async () => {
    const lockKey = 7_700_099
    const first = await acquireOrderStatusWorkerLock({ lockKey })
    expect(first).not.toBeNull()

    const second = await acquireOrderStatusWorkerLock({ lockKey })
    expect(second).toBeNull()

    await first?.release()

    const third = await acquireOrderStatusWorkerLock({ lockKey })
    expect(third).not.toBeNull()
    await third?.release()
  })
})
