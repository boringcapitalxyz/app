import {
  ensureOneClickConfigured,
  ensureOneClickOrder,
  hydrateOrderDisplayMeta,
} from './orderLifecycle.shared'
import type { Order, OrderStatus } from '@/shared/domain/types'

import type {
  GetPersistedOrderSnapshotInput,
  SubmitDepositTxInput,
} from './orderLifecycle.types'
import {
  oneClickStatus,
  oneClickSubmitDepositTx,
} from '@/server/integrations/oneclick'
import {
  appendOrderLegStatusEvents,
  syncOrderLedgerFromOrder,
} from '@/server/services/orderLedger'
import { createAppError } from '@/server/lib/errors/appError'
import { resolveOrderLifecyclePoint } from '@/server/services/orderLifecycleMetadata'
import { aggregateOrderStatus } from '@/server/services/orders'
import {
  markClosedFromOrder,
  markRunningFromOrder,
} from '@/server/store/investments'
import { getMockOrder, upsertMockOrder } from '@/server/store/orders'

const TERMINAL_ORDER_STATUSES = new Set<OrderStatus>([
  'SUCCESS',
  'FAILED',
  'REFUNDED',
  'INCOMPLETE_DEPOSIT',
])

function isTerminalOrderStatus(status: OrderStatus): boolean {
  return TERMINAL_ORDER_STATUSES.has(status)
}

async function buildOrderSyncPatch(args: {
  existing: Order
  observedAt: Date
}): Promise<Order> {
  const existing = args.existing

  const statuses = await Promise.all(
    existing.swapLegs.map(async (leg) => {
      const params: Record<string, string> = {
        depositAddress: leg.depositAddress,
      }
      if (leg.depositMemo) {
        params.depositMemo = leg.depositMemo
      }

      const res = await oneClickStatus(params)
      return {
        status: res.status,
        updatedAt: new Date(res.updatedAt),
        swapDetails: res.swapDetails,
      }
    }),
  )

  const swapLegs = existing.swapLegs.map((leg, idx) => {
    const next = {
      ...leg,
      status: statuses[idx]?.status ?? leg.status,
      updatedAt: statuses[idx]?.updatedAt ?? leg.updatedAt,
    }

    const details = statuses[idx]?.swapDetails
    if (details) next.swapDetails = details
    if (details?.amountIn) next.amountIn = details.amountIn
    if (details?.amountInFormatted) {
      next.amountInFormatted = details.amountInFormatted
    }
    if (details?.amountOut) {
      next.executedOutAmount = details.amountOut
    }
    if (details?.amountOutFormatted) {
      next.executedOutAmountFormatted = details.amountOutFormatted
    }

    return next
  })

  const nextStatus = aggregateOrderStatus(swapLegs.map((leg) => leg.status))
  const lifecyclePoint =
    nextStatus === 'SUCCESS'
      ? await resolveOrderLifecyclePoint({ order: existing, swapLegs })
      : null

  const openLifecycle =
    nextStatus === 'SUCCESS'
      ? {
          openSettledAt: lifecyclePoint?.settledAt ?? existing.openSettledAt,
          openIntentHash: lifecyclePoint?.intentHash ?? existing.openIntentHash,
          openTxHash: lifecyclePoint?.txHash ?? existing.openTxHash,
          openBlockHeight:
            lifecyclePoint?.blockHeight ?? existing.openBlockHeight,
          openBlockTimestamp:
            lifecyclePoint?.blockTimestamp ?? existing.openBlockTimestamp,
        }
      : {}

  return {
    ...existing,
    status: nextStatus,
    swapLegs,
    updatedAt: args.observedAt,
    ...openLifecycle,
  }
}

export async function submitOrderDepositTx(
  input: SubmitDepositTxInput,
  user: { intentsAccountId: string },
): Promise<Order> {
  const existing = await getMockOrder(input.orderId)
  if (!existing) {
    throw createAppError({
      domain: 'ORDER',
      reason: 'NOT_FOUND',
      debug: {
        entityId: input.orderId,
      },
      internalDebug: {
        entityId: input.orderId,
      },
    })
  }

  if (existing.intentsAccountId !== user.intentsAccountId) {
    throw createAppError({
      domain: 'INVESTMENT',
      reason: 'OWNER_MISMATCH',
      userMessage: 'Connected wallet does not match the investment owner.',
      debug: {
        entityId: existing.investmentId,
      },
      internalDebug: {
        entityId: existing.investmentId,
        input: {
          expectedIntentsAccountId: existing.intentsAccountId,
          actualIntentsAccountId: user.intentsAccountId,
        },
      },
    })
  }

  ensureOneClickConfigured()
  ensureOneClickOrder(existing)

  await Promise.all(
    existing.swapLegs.map((leg) =>
      oneClickSubmitDepositTx({
        txHash: input.txHash,
        depositAddress: leg.depositAddress,
        nearSenderAccount: existing.intentsAccountId,
        memo: leg.depositMemo,
      }),
    ),
  )

  const now = new Date()
  const next: Order = {
    ...existing,
    depositTxHash: input.txHash,
    depositSubmittedAt: now,
    status: 'KNOWN_DEPOSIT_TX',
    swapLegs: existing.swapLegs.map((leg) => ({
      ...leg,
      status:
        leg.status === 'PENDING_DEPOSIT' ? 'KNOWN_DEPOSIT_TX' : leg.status,
    })),
    updatedAt: now,
  }

  const saved = await upsertMockOrder(next)
  return await hydrateOrderDisplayMeta(saved)
}

export async function syncOrderStatusFromProvider(
  input: GetPersistedOrderSnapshotInput,
): Promise<Order> {
  const existing = await getMockOrder(input.orderId)
  if (!existing) {
    throw createAppError({
      domain: 'ORDER',
      reason: 'NOT_FOUND',
      debug: {
        entityId: input.orderId,
      },
      internalDebug: {
        entityId: input.orderId,
      },
    })
  }

  ensureOneClickConfigured()
  ensureOneClickOrder(existing)

  const now = new Date()
  const next = await buildOrderSyncPatch({ existing, observedAt: now })

  const saved = await upsertMockOrder(next)
  await appendOrderLegStatusEvents({
    orderId: saved.id,
    previousOrder: existing,
    nextOrder: saved,
    observedAt: now,
  })
  if (saved.status === 'SUCCESS') {
    await syncOrderLedgerFromOrder({ order: saved })
  }

  if (isTerminalOrderStatus(saved.status)) {
    if (saved.quote.kind === 'INVEST') {
      if (saved.status === 'SUCCESS') {
        await markRunningFromOrder({
          investmentId: saved.investmentId,
          order: saved,
          now,
        })
      }
    } else if (saved.quote.kind === 'EXIT' && saved.status === 'SUCCESS') {
      await markClosedFromOrder({
        investmentId: saved.investmentId,
        order: saved,
        now,
      })
    }
  }

  return await hydrateOrderDisplayMeta(saved)
}

export async function getPersistedOrderSnapshot(
  input: GetPersistedOrderSnapshotInput,
): Promise<Order> {
  const existing = await getMockOrder(input.orderId)
  if (!existing) {
    throw createAppError({
      domain: 'ORDER',
      reason: 'NOT_FOUND',
      debug: {
        entityId: input.orderId,
      },
      internalDebug: {
        entityId: input.orderId,
      },
    })
  }

  return await hydrateOrderDisplayMeta(existing)
}
