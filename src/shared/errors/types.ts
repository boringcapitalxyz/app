import type { AuthReason } from './reasons/auth'
import type { BucketReason } from './reasons/bucket'
import type { ConfigReason } from './reasons/config'
import type { DepositReason } from './reasons/deposit'
import type { InvestmentReason } from './reasons/investment'
import type { MarketDataReason } from './reasons/marketData'
import type { OrderReason } from './reasons/order'
import type { QuoteReason } from './reasons/quote'
import type { SystemReason } from './reasons/system'
import type { TransportReason } from './reasons/transport'
import type { ValidationReason } from './reasons/validation'
import type { WalletReason } from './reasons/wallet'
import type { WithdrawReason } from './reasons/withdraw'

export type DomainReasonMap = {
  AUTH: AuthReason
  VALIDATION: ValidationReason
  BUCKET: BucketReason
  INVESTMENT: InvestmentReason
  ORDER: OrderReason
  QUOTE: QuoteReason
  DEPOSIT: DepositReason
  WITHDRAW: WithdrawReason
  WALLET: WalletReason
  MARKET_DATA: MarketDataReason
  TRANSPORT: TransportReason
  CONFIG: ConfigReason
  SYSTEM: SystemReason
}

export type ErrorDomain = keyof DomainReasonMap

export type MachineReason<TDomain extends ErrorDomain = ErrorDomain> = {
  domain: TDomain
  reason: DomainReasonMap[TDomain]
  code: `${TDomain}_${DomainReasonMap[TDomain]}`
}

export type AppTransportMetadata = {
  trpcCode?: string
  httpStatus?: number
  jsonRpcCode?: number
}

export type UserMessage = {
  message: string
}

export type FieldError = {
  field: string
  machine: MachineReason<'VALIDATION'>
  user: UserMessage
}

export type PublicDebugContext = {
  requestId?: string
  retryable?: boolean
  entityId?: string
  path?: string
  fieldErrors?: Array<FieldError>
  liquiditySymbols?: Array<string>
  affectedRoutes?: Array<string>
}

export type InternalDebugContext = PublicDebugContext & {
  upstream?: {
    service?: string
    status?: number
    correlationId?: string
    code?: string | number
    url?: string
    retryable?: boolean
  }
  causeName?: string
  causeMessage?: string
  stack?: string
  input?: unknown
}

export type PublicAppError = {
  machine: MachineReason
  user: UserMessage
  debug: PublicDebugContext
}

export function toMachineCode<TDomain extends ErrorDomain>(
  domain: TDomain,
  reason: DomainReasonMap[TDomain],
): `${TDomain}_${DomainReasonMap[TDomain]}` {
  return `${domain}_${reason}`
}

export function createMachineReason<TDomain extends ErrorDomain>(args: {
  domain: TDomain
  reason: DomainReasonMap[TDomain]
}): MachineReason<TDomain> {
  return {
    domain: args.domain,
    reason: args.reason,
    code: toMachineCode(args.domain, args.reason),
  }
}

export function isMachineReason(value: unknown): value is MachineReason {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (
    typeof record.domain === 'string' &&
    typeof record.reason === 'string' &&
    typeof record.code === 'string'
  )
}

export function isFieldError(value: unknown): value is FieldError {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  const user = record.user
  return (
    typeof record.field === 'string' &&
    isMachineReason(record.machine) &&
    !!user &&
    typeof user === 'object' &&
    typeof (user as { message?: unknown }).message === 'string'
  )
}

export function isPublicDebugContext(
  value: unknown,
): value is PublicDebugContext {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  if (
    'requestId' in record &&
    record.requestId !== undefined &&
    typeof record.requestId !== 'string'
  ) {
    return false
  }
  if (
    'retryable' in record &&
    record.retryable !== undefined &&
    typeof record.retryable !== 'boolean'
  ) {
    return false
  }
  if (
    'entityId' in record &&
    record.entityId !== undefined &&
    typeof record.entityId !== 'string'
  ) {
    return false
  }
  if (
    'path' in record &&
    record.path !== undefined &&
    typeof record.path !== 'string'
  ) {
    return false
  }
  if ('fieldErrors' in record && record.fieldErrors !== undefined) {
    if (!Array.isArray(record.fieldErrors)) return false
    if (!record.fieldErrors.every((fieldError) => isFieldError(fieldError))) {
      return false
    }
  }
  return true
}

export function isPublicAppError(value: unknown): value is PublicAppError {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  const user = record.user
  return (
    isMachineReason(record.machine) &&
    !!user &&
    typeof user === 'object' &&
    typeof (user as { message?: unknown }).message === 'string' &&
    isPublicDebugContext(record.debug)
  )
}
