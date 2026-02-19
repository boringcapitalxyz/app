import { authIdentity } from '@defuse-protocol/internal-utils'
import { TRPCError } from '@trpc/server'

import type { CloseOpenInvestmentInput } from './orderLifecycle.types'

import {
  deleteOpenInvestmentForOwner,
  getInvestmentById,
} from '@/server/store/investments'

export async function closeOpenInvestment(input: CloseOpenInvestmentInput) {
  const investment = await getInvestmentById(input.investmentId)
  if (!investment) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Investment not found' })
  }

  if (investment.status !== 'OPEN') {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Only OPEN investments can be closed.',
    })
  }

  if (investment.pendingOrderId) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Investment has an order in progress and cannot be closed.',
    })
  }

  const intentsAccountId = authIdentity.authHandleToIntentsUserId(
    input.userAddress,
    input.userChainType,
  )
  if (intentsAccountId !== investment.intentsAccountId) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Connected wallet does not match the investment owner.',
    })
  }

  const deleted = await deleteOpenInvestmentForOwner({
    investmentId: investment.id,
    intentsAccountId,
  })

  if (!deleted) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Investment is not in a closable state.',
    })
  }

  return { investmentId: investment.id }
}
