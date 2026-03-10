import { render, screen } from '@testing-library/react'
import { describe, it } from 'vitest'

import { AppErrorPanel } from './AppErrorPanel'

import {
  createClientFieldError,
  createClientValidationAppError,
} from '@/client/integrations/trpc/appError'

describe('AppErrorPanel', () => {
  it('renders normalized message, retry hint, request id, and field errors', () => {
    const appError = createClientValidationAppError({
      reason: 'FIELD_INVALID',
      userMessage: 'Review the highlighted fields.',
      fieldErrors: [
        createClientFieldError({
          field: 'amount',
          reason: 'FIELD_REQUIRED',
          message: 'Enter an amount.',
        }),
      ],
      debug: {
        requestId: 'req-app-1',
        retryable: true,
      },
    })

    render(<AppErrorPanel error={{ data: { appError } }} />)

    screen.getByText('Review the highlighted fields.')
    screen.getByText('You can retry this request.')
    screen.getByText('Request: req-app-1')
    screen.getByText(
      (_, element) =>
        element instanceof HTMLLIElement &&
        element.textContent === 'amount: Enter an amount.',
    )
  })
})
