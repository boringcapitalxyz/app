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
  getMockOrder,
  listMockOrders,
  upsertMockOrder,
} from '@/server/store/orders'

export async function submitOrderDepositTx(
  input: SubmitDepositTxInput,
): Promise<Order> {
  const existing = await getMockOrder(input.orderId)
  if (!existing) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Order not found' })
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

export async function pollOrderStatus(
  input: PollOrderStatusInput,
): Promise<Order> {
  const existing = await getMockOrder(input.orderId)
  if (!existing) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Order not found' })
  }

  ensureOneClickConfigured()
  ensureOneClickOrder(existing)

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

  const now = new Date()
  const nextStatus = aggregateOrderStatus(swapLegs.map((l) => l.status))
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

  const next: Order = {
    ...existing,
    status: nextStatus,
    quote: { ...existing.quote, legs: quoteLegs },
    swapLegs,
    updatedAt: now,
    ...openLifecycle,
  }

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

  if (
    nextStatus === 'SUCCESS' &&
    lifecyclePoint &&
    next.quote.kind === 'EXIT' &&
    next.quote.exitForOrderId
  ) {
    const linkedInvestment = await getMockOrder(next.quote.exitForOrderId)
    if (linkedInvestment) {
      const successfulOrders = await listMockOrders({
        accountId: linkedInvestment.intentsAccountId,
        statuses: ['SUCCESS'],
        limit: 10_000,
      })

      let latestExitForInvestment: Order | null = null
      for (const candidate of successfulOrders) {
        if (candidate.quote.kind !== 'EXIT') continue
        if (candidate.quote.exitForOrderId !== linkedInvestment.id) continue

        if (!latestExitForInvestment) {
          latestExitForInvestment = candidate
          continue
        }

        const candidateCreatedAtMs = candidate.createdAt.getTime()
        const latestCreatedAtMs = latestExitForInvestment.createdAt.getTime()
        if (
          candidateCreatedAtMs > latestCreatedAtMs ||
          (candidateCreatedAtMs === latestCreatedAtMs &&
            candidate.updatedAt.getTime() >
              latestExitForInvestment.updatedAt.getTime())
        ) {
          latestExitForInvestment = candidate
        }
      }

      if (latestExitForInvestment?.id === next.id) {
        await upsertMockOrder({
          ...linkedInvestment,
          closeSettledAt:
            lifecyclePoint.settledAt ?? linkedInvestment.closeSettledAt,
          closeIntentHash:
            lifecyclePoint.intentHash ?? linkedInvestment.closeIntentHash,
          closeTxHash: lifecyclePoint.txHash ?? linkedInvestment.closeTxHash,
          closeBlockHeight:
            lifecyclePoint.blockHeight ?? linkedInvestment.closeBlockHeight,
          closeBlockTimestamp:
            lifecyclePoint.blockTimestamp ??
            linkedInvestment.closeBlockTimestamp,
          updatedAt: now,
        })
      }
    }
  }

  return await hydrateOrderDisplayMeta(saved)
}
