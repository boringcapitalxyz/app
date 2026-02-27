import { TRPCError } from '@trpc/server'

import {
  ensureOneClickConfigured,
  ensureOneClickOrder,
  hydrateOrderDisplayMeta,
} from './orderLifecycle.shared'
import type { Order, OrderStatus } from '@/shared/domain/types'

import type {
  PollOrderStatusInput,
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
import { resolveOrderLifecyclePoint } from '@/server/services/orderLifecycleMetadata'
import { aggregateOrderStatus } from '@/server/services/orders'
import {
  clearPendingOrder,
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
        status: res.status as OrderStatus,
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
    if (details?.amountOutFormatted) {
      next.amountOutFormatted = details.amountOutFormatted
    }

    return next
  })

  const quoteLegs = existing.quote.legs.map((leg, idx) => {
    const details = statuses[idx]?.swapDetails
    const status = statuses[idx]?.status
    if (!details) return leg
    if (status !== 'SUCCESS') return leg

    const next = { ...leg }
    if (details.amountOut) next.estimatedOutAmount = details.amountOut
    if (details.amountOutFormatted) {
      next.estimatedOutAmountFormatted = details.amountOutFormatted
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
    quote: { ...existing.quote, legs: quoteLegs },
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
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Order not found' })
  }

  if (existing.intentsAccountId !== user.intentsAccountId) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Connected wallet does not match the investment owner.',
    })
  }

  ensureOneClickConfigured()
  const { depositType } = ensureOneClickOrder(existing)
  if (depositType === 'ORIGIN_CHAIN') {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message:
        'Manual deposit submission is not supported for origin-chain deposits. Use status polling instead.',
    })
  }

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
  input: PollOrderStatusInput,
): Promise<Order> {
  const existing = await getMockOrder(input.orderId)
  if (!existing) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Order not found' })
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
      } else {
        await clearPendingOrder({
          investmentId: saved.investmentId,
          pendingOrderId: saved.id,
          now,
        })
      }
    } else if (saved.status === 'SUCCESS') {
      await markClosedFromOrder({
        investmentId: saved.investmentId,
        order: saved,
        now,
      })
    } else {
      await clearPendingOrder({
        investmentId: saved.investmentId,
        pendingOrderId: saved.id,
        now,
      })
    }
  }

  return await hydrateOrderDisplayMeta(saved)
}

export async function pollOrderStatus(
  input: PollOrderStatusInput,
): Promise<Order> {
  const existing = await getMockOrder(input.orderId)
  if (!existing) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Order not found' })
  }

  return await hydrateOrderDisplayMeta(existing)
}
