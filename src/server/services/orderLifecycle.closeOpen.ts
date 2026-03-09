import {
  deletePreparedOrderDraft,
  loadPreparedOrderDraftByInvestmentId,
} from './orderLifecycle.prepared'
import type { CloseOpenInvestmentInput } from './orderLifecycle.types'

import { createAppError } from '@/server/lib/errors/appError'
import {
  closeOpenInvestmentForOwner,
  getInvestmentById,
} from '@/server/store/investments'
import { getActiveOrderForInvestment } from '@/server/store/orders'

const CLOSE_OPEN_IN_PROGRESS_MESSAGE =
  'Investment has an order in progress and cannot be closed.'

export async function closeOpenInvestment(
  input: CloseOpenInvestmentInput,
  user: { intentsAccountId: string },
) {
  const investment = await getInvestmentById(input.investmentId)
  if (!investment) {
    throw createAppError({
      domain: 'INVESTMENT',
      reason: 'NOT_FOUND',
      userMessage: 'Investment not found',
      debug: {
        entityId: input.investmentId,
      },
      internalDebug: {
        entityId: input.investmentId,
      },
    })
  }

  if (investment.status !== 'OPEN') {
    throw createAppError({
      domain: 'INVESTMENT',
      reason: 'STATE_OPEN_REQUIRED',
      userMessage: 'Only OPEN investments can be closed.',
      debug: {
        entityId: investment.id,
      },
      internalDebug: {
        entityId: investment.id,
        input: {
          currentStatus: investment.status,
        },
      },
    })
  }

  const activeOrder = await getActiveOrderForInvestment({
    investmentId: investment.id,
  })
  if (activeOrder) {
    throw createAppError({
      domain: 'ORDER',
      reason: 'ALREADY_IN_PROGRESS',
      userMessage: CLOSE_OPEN_IN_PROGRESS_MESSAGE,
      debug: {
        entityId: investment.id,
      },
      internalDebug: {
        entityId: investment.id,
        input: {
          activeOrderId: activeOrder.id,
        },
      },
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
    throw createAppError({
      domain: 'ORDER',
      reason: 'ALREADY_IN_PROGRESS',
      userMessage: CLOSE_OPEN_IN_PROGRESS_MESSAGE,
      debug: {
        entityId: investment.id,
      },
      internalDebug: {
        entityId: investment.id,
        input: {
          draftExecutionId: preparedDraft.draft.draftExecutionId,
        },
      },
    })
  }

  const intentsAccountId = user.intentsAccountId
  if (intentsAccountId !== investment.intentsAccountId) {
    throw createAppError({
      domain: 'INVESTMENT',
      reason: 'OWNER_MISMATCH',
      userMessage: 'Connected wallet does not match the investment owner.',
      debug: {
        entityId: investment.id,
      },
      internalDebug: {
        entityId: investment.id,
        input: {
          expectedIntentsAccountId: investment.intentsAccountId,
          actualIntentsAccountId: intentsAccountId,
        },
      },
    })
  }

  const closed = await closeOpenInvestmentForOwner({
    investmentId: investment.id,
    intentsAccountId,
  })

  if (!closed) {
    throw createAppError({
      domain: 'INVESTMENT',
      reason: 'STATE_NOT_CLOSABLE',
      userMessage: 'Investment is not in a closable state.',
      debug: {
        entityId: investment.id,
      },
      internalDebug: {
        entityId: investment.id,
      },
    })
  }

  return { investmentId: investment.id }
}
