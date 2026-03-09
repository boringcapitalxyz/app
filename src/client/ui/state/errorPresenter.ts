import type { FieldError, PublicAppError } from '@/shared/errors'

import { normalizeAppError } from '@/client/integrations/trpc/appError'

export type PresentedAppError = {
  appError: PublicAppError
  message: string
  requestId: string | null
  retryable: boolean
  fieldErrors: Array<FieldError>
}

export function presentAppError(error: unknown): PresentedAppError {
  const appError = normalizeAppError(error)
  return {
    appError,
    message: appError.user.message,
    requestId: appError.debug.requestId ?? null,
    retryable: appError.debug.retryable ?? false,
    fieldErrors: appError.debug.fieldErrors ?? [],
  }
}
