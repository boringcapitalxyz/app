import { render, screen } from '@testing-library/react'
import { describe, it } from 'vitest'

import { OrderExecutionStatusPanel } from './OrderExecutionStatusPanel'

import {
  createClientFieldError,
  createClientValidationAppError,
} from '@/client/integrations/trpc/appError'
import { presentAppError } from '@/client/ui/state/errorPresenter'

describe('OrderExecutionStatusPanel', () => {
  it('renders structured error details through the shared app error panel', () => {
    const error = presentAppError(
      createClientValidationAppError({
        reason: 'FIELD_INVALID',
        userMessage: 'Execution could not continue.',
        fieldErrors: [
          createClientFieldError({
            field: 'amount',
            reason: 'FIELD_INVALID',
            message: 'Amount is below the supported minimum.',
          }),
        ],
        debug: {
          requestId: 'req-order-1',
          retryable: true,
        },
      }),
    )

    render(
      <OrderExecutionStatusPanel
        phase="TERMINAL"
        status="FAILED"
        orderId="order-123"
        error={error}
      />,
    )

    screen.getByText('Execution finished with a terminal failure.')
    screen.getByText('Execution could not continue.')
    screen.getByText('You can retry this request.')
    screen.getByText('Request: req-order-1')
    screen.getByText(
      (_, element) =>
        element instanceof HTMLLIElement &&
        element.textContent ===
          'amount: Amount is below the supported minimum.',
    )
  })
})
