import { TRPCError } from '@trpc/server'

import {
  deletePreparedOrderDraft,
  loadPreparedOrderDraftByInvestmentId,
} from './orderLifecycle.prepared'
import type { CloseOpenInvestmentInput } from './orderLifecycle.types'

import {
  closeOpenInvestmentForOwner,
  getInvestmentById,
} from '@/server/store/investments'
import { getActiveOrderForInvestment } from '@/server/store/orders'

export async function closeOpenInvestment(
  input: CloseOpenInvestmentInput,
  user: { intentsAccountId: string },
) {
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

  const activeOrder = await getActiveOrderForInvestment({
    investmentId: investment.id,
  })
  if (activeOrder) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Investment has an order in progress and cannot be closed.',
    })
  }

  const preparedDraft = await loadPreparedOrderDraftByInvestmentId({
    investmentId: investment.id,
  })
  if (preparedDraft?.isExpired) {
    await deletePreparedOrderDraft({
      draftExecutionId: preparedDraft.draft.draftExecutionId,
    })
  } else if (preparedDraft) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Investment has an order in progress and cannot be closed.',
    })
  }

  const intentsAccountId = user.intentsAccountId
  if (intentsAccountId !== investment.intentsAccountId) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Connected wallet does not match the investment owner.',
    })
  }

  const closed = await closeOpenInvestmentForOwner({
    investmentId: investment.id,
    intentsAccountId,
  })

  if (!closed) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Investment is not in a closable state.',
    })
  }

  return { investmentId: investment.id }
}
