import type {
  AppTransportMetadata,
  DomainReasonMap,
  ErrorDomain,
  FieldError,
  InternalDebugContext,
  PublicAppError,
  PublicDebugContext,
  ValidationReason,
} from '@/shared/errors'
import {
  createMachineReason,
  getAppErrorCatalogEntry,
  isPublicAppError,
} from '@/shared/errors'

type AppErrorInit = {
  publicError: PublicAppError
  internalDebug: InternalDebugContext
  transport?: AppTransportMetadata
  cause?: unknown
  name?: string
}

const APP_ERROR_BRAND = Symbol('app-error')

function compactDebug<T extends Record<string, unknown>>(value: T): T {
  const out = {} as T
  for (const [key, entry] of Object.entries(value)) {
    if (entry !== undefined) {
      ;(out as Record<string, unknown>)[key] = entry
    }
  }
  return out
}

export class AppError extends Error {
  readonly appError: PublicAppError
  readonly internalDebug: InternalDebugContext
  readonly transport?: AppTransportMetadata
  readonly [APP_ERROR_BRAND] = true

  constructor(args: AppErrorInit) {
    super(args.publicError.user.message, { cause: args.cause })
    this.name = args.name ?? 'AppError'
    this.appError = args.publicError
    this.internalDebug = args.internalDebug
    this.transport = args.transport
  }
}

export function isAppError(err: unknown): err is AppError {
  if (err instanceof AppError) {
    return true
  }

  if (!err || typeof err !== 'object') {
    return false
  }

  const record = err as Record<string, unknown>
  return (
    isPublicAppError(record.appError) &&
    !!record.internalDebug &&
    typeof record.internalDebug === 'object'
  )
}

export function serializePublicError(
  err: AppError | PublicAppError,
): PublicAppError {
  return isPublicAppError(err)
    ? err
    : {
        machine: err.appError.machine,
        user: { ...err.appError.user },
        debug: {
          ...err.appError.debug,
          fieldErrors: err.appError.debug.fieldErrors?.map((fieldError) => ({
            field: fieldError.field,
            machine: fieldError.machine,
            user: { ...fieldError.user },
          })),
          liquiditySymbols: err.appError.debug.liquiditySymbols
            ? [...err.appError.debug.liquiditySymbols]
            : undefined,
          affectedRoutes: err.appError.debug.affectedRoutes
            ? [...err.appError.debug.affectedRoutes]
            : undefined,
        },
      }
}

export function applyAppErrorContext(
  err: AppError,
  context: {
    requestId?: string
    path?: string
    input?: unknown
  },
): AppError {
  if (context.requestId && !err.appError.debug.requestId) {
    err.appError.debug.requestId = context.requestId
    err.internalDebug.requestId = context.requestId
  }

  if (context.path && !err.appError.debug.path) {
    err.appError.debug.path = context.path
    err.internalDebug.path = context.path
  }

  if (context.input !== undefined && err.internalDebug.input === undefined) {
    err.internalDebug.input = context.input
  }

  return err
}

export function createFieldError(args: {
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

export function createValidationAppError(args: {
  reason: Extract<ValidationReason, 'FIELD_REQUIRED' | 'FIELD_INVALID'>
  fieldErrors: Array<FieldError>
  userMessage?: string
  debug?: Partial<PublicDebugContext>
  internalDebug?: Partial<InternalDebugContext>
  cause?: unknown
}): AppError {
  return createAppError({
    domain: 'VALIDATION',
    reason: args.reason,
    userMessage: args.userMessage,
    debug: {
      ...args.debug,
      fieldErrors: args.fieldErrors,
    },
    internalDebug: {
      ...args.internalDebug,
      fieldErrors: args.fieldErrors,
    },
    cause: args.cause,
  })
}

export function createAppError<TDomain extends ErrorDomain>(args: {
  domain: TDomain
  reason: DomainReasonMap[TDomain]
  userMessage?: string
  debug?: Partial<PublicDebugContext>
  internalDebug?: Partial<InternalDebugContext>
  transport?: AppTransportMetadata
  cause?: unknown
  name?: string
}): AppError {
  const machine = createMachineReason({
    domain: args.domain,
    reason: args.reason,
  })
  const entry = getAppErrorCatalogEntry({
    domain: args.domain,
    reason: args.reason,
  })
  const publicDebug = compactDebug({
    retryable:
      args.debug?.retryable ?? args.internalDebug?.retryable ?? entry.retryable,
    requestId: args.debug?.requestId ?? args.internalDebug?.requestId,
    entityId: args.debug?.entityId ?? args.internalDebug?.entityId,
    path: args.debug?.path ?? args.internalDebug?.path,
    fieldErrors:
      args.debug?.fieldErrors ?? args.internalDebug?.fieldErrors ?? undefined,
    liquiditySymbols:
      args.debug?.liquiditySymbols ??
      args.internalDebug?.liquiditySymbols ??
      undefined,
    affectedRoutes:
      args.debug?.affectedRoutes ??
      args.internalDebug?.affectedRoutes ??
      undefined,
  })

  const internalDebug = compactDebug({
    ...publicDebug,
    ...args.internalDebug,
  })

  return new AppError({
    name: args.name,
    cause: args.cause,
    publicError: {
      machine,
      user: { message: args.userMessage ?? entry.userMessage },
      debug: publicDebug,
    },
    internalDebug,
    transport: {
      ...entry.transport,
      ...args.transport,
    },
  })
}
