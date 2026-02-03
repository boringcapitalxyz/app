import { TRPCError } from '@trpc/server'

import type {
  Basket,
  OrderStatus,
  QuoteLeg,
  Token,
} from '@/shared/domain/types'

import { getBasketById } from '@/server/store/baskets'
import { getIntentTokenMetadata } from '@/server/services/tokenMetadata'
import { decimalToBaseUnits, formatBaseUnits } from '@/shared/domain/units'

/**
 * Allocates a total base-unit amount across multiple legs by weight (in basis points).
 * Any remainder from integer division is assigned to the first leg.
 */
export function allocateByWeightBps(
  totalBase: bigint,
  weightsBps: Array<number>,
): Array<bigint> {
  const allocations = weightsBps.map((w) => (totalBase * BigInt(w)) / 10_000n)

  const allocatedSum = allocations.reduce((sum, n) => sum + n, 0n)
  const remainder = totalBase - allocatedSum
  if (remainder !== 0n && allocations.length > 0) {
    allocations[0] = allocations[0] + remainder
  }

  return allocations
}

/**
 * Aggregates individual leg statuses into a single order status.
 * Priority: FAILED > REFUNDED > INCOMPLETE_DEPOSIT > SUCCESS > PROCESSING > KNOWN_DEPOSIT_TX > PENDING_DEPOSIT
 */
export function aggregateOrderStatus(
  statuses: Array<OrderStatus>,
): OrderStatus {
  if (statuses.includes('FAILED')) return 'FAILED'
  if (statuses.includes('REFUNDED')) return 'REFUNDED'
  if (statuses.includes('INCOMPLETE_DEPOSIT')) return 'INCOMPLETE_DEPOSIT'

  if (statuses.length > 0 && statuses.every((s) => s === 'SUCCESS')) {
    return 'SUCCESS'
  }

  if (statuses.includes('PROCESSING')) return 'PROCESSING'
  if (statuses.includes('KNOWN_DEPOSIT_TX')) return 'KNOWN_DEPOSIT_TX'

  return 'PENDING_DEPOSIT'
}

export interface PrepareQuoteLegsInput {
  basketId: string
  fundingTokenId: string
  spendAmount: string
  slippageBps: number
}

export interface PrepareQuoteLegsResult {
  basket: Basket
  fundingToken: Token
  legs: Array<QuoteLeg>
  allocationsBase: Array<bigint>
}

/**
 * Prepares the quote legs for a basket order.
 * Consolidates shared logic between preview and confirm procedures.
 *
 * @throws TRPCError NOT_FOUND if basket is not found
 * @throws TRPCError BAD_REQUEST if funding token is unsupported
 */
export async function prepareQuoteLegs(
  input: PrepareQuoteLegsInput,
  getFundingTokenMeta: (id: string) => Promise<Token | undefined>,
): Promise<PrepareQuoteLegsResult> {
  const record = await getBasketById(input.basketId)
  if (!record) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Basket not found' })
  }

  const basket = record.basket

  const fundingToken = await getFundingTokenMeta(input.fundingTokenId)
  if (!fundingToken) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Unsupported funding token',
    })
  }

  const totalBase = decimalToBaseUnits(input.spendAmount, fundingToken.decimals)
  const allocationsBase = allocateByWeightBps(
    totalBase,
    basket.components.map((c) => c.weightBps),
  )

  const tokenMetaById = await getIntentTokenMetadata(
    basket.components.map((c) => c.assetId),
  )

  const legs: Array<QuoteLeg> = basket.components.map((c, idx) => {
    const base = allocationsBase[idx] ?? 0n
    const meta = tokenMetaById.get(c.assetId)
    return {
      assetId: c.assetId,
      weightBps: c.weightBps,
      spendAmount: formatBaseUnits(base, fundingToken.decimals),
      token: meta
        ? {
            symbol: meta.symbol ?? c.assetId,
            icon: meta.icon,
          }
        : undefined,
    }
  })

  return { basket, fundingToken, legs, allocationsBase }
}
