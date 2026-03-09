import type { AppError } from './appError'
import { logger } from '@/server/lib/logger'

const LOGGED_APP_ERROR = Symbol('logged-app-error')

function summarizeInput(value: unknown): unknown {
  if (value === undefined) return undefined
  if (value === null) return null
  if (Array.isArray(value)) {
    return { type: 'array', length: value.length }
  }
  if (typeof value === 'object') {
    return {
      type: 'object',
      keys: Object.keys(value as Record<string, unknown>).slice(0, 20),
    }
  }
  return value
}

export function logAppError(err: AppError): void {
  const logged = err as AppError & { [LOGGED_APP_ERROR]?: boolean }
  if (logged[LOGGED_APP_ERROR]) return
  logged[LOGGED_APP_ERROR] = true

  logger.error({
    event: 'app_error',
    requestId: err.appError.debug.requestId,
    domain: err.appError.machine.domain,
    reason: err.appError.machine.reason,
    code: err.appError.machine.code,
    userMessage: err.appError.user.message,
    retryable: err.appError.debug.retryable,
    entityId: err.appError.debug.entityId,
    path: err.appError.debug.path,
    upstream: err.internalDebug.upstream,
    causeName: err.internalDebug.causeName,
    causeMessage: err.internalDebug.causeMessage,
    stack: err.internalDebug.stack,
    input: summarizeInput(err.internalDebug.input),
  })
}
