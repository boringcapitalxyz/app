import type {
  DomainReasonMap,
  ErrorDomain,
  FieldError,
  PublicAppError,
  PublicDebugContext,
  ValidationReason,
} from '@/shared/errors'
import {
  createMachineReason,
  getAppErrorCatalogEntry,
  inferLegacyMachineFromMessage,
  isPublicAppError,
} from '@/shared/errors'

function compactDebug(debug: Partial<PublicDebugContext>): PublicDebugContext {
  const out: PublicDebugContext = {}
  for (const [key, value] of Object.entries(debug) as Array<
    [string, unknown]
  >) {
    if (value === undefined) continue
    ;(out as Record<string, unknown>)[key] = value
  }
  return out
}

function getNestedValue(value: unknown, path: Array<string>): unknown {
  let current = value
  for (const key of path) {
    if (!current || typeof current !== 'object') return undefined
    current = (current as Record<string, unknown>)[key]
  }
  return current
}

function buildFallbackPublicError(message: string): PublicAppError {
  const inferred = inferLegacyMachineFromMessage(message)
  if (inferred) {
    const entry = getAppErrorCatalogEntry({
      domain: inferred.machine.domain,
      reason: inferred.machine.reason,
    })
    return {
      machine: inferred.machine,
      user: { message: entry.userMessage },
      debug: {
        retryable: entry.retryable,
        ...inferred.debug,
      },
    }
  }

  const machine = createMachineReason({
    domain: 'SYSTEM',
    reason: 'UNEXPECTED',
  })
  const entry = getAppErrorCatalogEntry({
    domain: 'SYSTEM',
    reason: 'UNEXPECTED',
  })

  return {
    machine,
    user: {
      message: entry.userMessage,
    },
    debug: {
      retryable: entry.retryable,
    },
  }
}

export function createClientAppError<TDomain extends ErrorDomain>(args: {
  domain: TDomain
  reason: DomainReasonMap[TDomain]
  userMessage?: string
  debug?: Partial<PublicDebugContext>
}): PublicAppError {
  const entry = getAppErrorCatalogEntry({
    domain: args.domain,
    reason: args.reason,
  })

  return {
    machine: createMachineReason({
      domain: args.domain,
      reason: args.reason,
    }),
    user: {
      message: args.userMessage ?? entry.userMessage,
    },
    debug: compactDebug({
      retryable: args.debug?.retryable ?? entry.retryable,
      requestId: args.debug?.requestId,
      entityId: args.debug?.entityId,
      path: args.debug?.path,
      fieldErrors: args.debug?.fieldErrors,
      liquiditySymbols: args.debug?.liquiditySymbols,
      affectedRoutes: args.debug?.affectedRoutes,
    }),
  }
}

export function createClientFieldError(args: {
  field: string
  reason: ValidationReason
  message?: string
}): FieldError {
  const machine = createMachineReason({
    domain: 'VALIDATION',
    reason: args.reason,
  })
  const entry = getAppErrorCatalogEntry({
    domain: 'VALIDATION',
    reason: args.reason,
  })

  return {
    field: args.field,
    machine,
    user: { message: args.message ?? entry.userMessage },
  }
}

export function createClientValidationAppError(args: {
  reason: Extract<ValidationReason, 'FIELD_REQUIRED' | 'FIELD_INVALID'>
  fieldErrors: Array<FieldError>
  userMessage?: string
  debug?: Partial<PublicDebugContext>
}): PublicAppError {
  return createClientAppError({
    domain: 'VALIDATION',
    reason: args.reason,
    userMessage: args.userMessage,
    debug: {
      ...args.debug,
      fieldErrors: args.fieldErrors,
    },
  })
}

export function toAppErrorError(
  appError: PublicAppError,
): Error & { appError: PublicAppError } {
  return Object.assign(new Error(appError.user.message), {
    name: 'AppError',
    appError,
  })
}

export function normalizeAppError(error: unknown): PublicAppError {
  if (isPublicAppError(error)) return error

  const directPaths = [
    ['appError'],
    ['data', 'appError'],
    ['shape', 'data', 'appError'],
    ['error', 'data', 'appError'],
    ['error', 'error', 'data', 'appError'],
  ]

  for (const path of directPaths) {
    const nested = getNestedValue(error, path)
    if (isPublicAppError(nested)) return nested
  }

  const message =
    (typeof getNestedValue(error, ['message']) === 'string'
      ? (getNestedValue(error, ['message']) as string)
      : undefined) ??
    (typeof getNestedValue(error, ['error', 'message']) === 'string'
      ? (getNestedValue(error, ['error', 'message']) as string)
      : undefined) ??
    String(error)

  const fallback = buildFallbackPublicError(message)
  const requestId =
    (typeof getNestedValue(error, [
      'data',
      'appError',
      'debug',
      'requestId',
    ]) === 'string'
      ? (getNestedValue(error, [
          'data',
          'appError',
          'debug',
          'requestId',
        ]) as string)
      : undefined) ??
    (typeof getNestedValue(error, [
      'shape',
      'data',
      'appError',
      'debug',
      'requestId',
    ]) === 'string'
      ? (getNestedValue(error, [
          'shape',
          'data',
          'appError',
          'debug',
          'requestId',
        ]) as string)
      : undefined)

  if (requestId) {
    fallback.debug.requestId = requestId
  }

  return fallback
}

export function getAppErrorMessage(error: unknown): string {
  return normalizeAppError(error).user.message
}
