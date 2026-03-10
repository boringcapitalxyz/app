const UPSTREAM_ERROR_RE =
  /near rpc|fetch failed|network|timeout|timed out|socket/i

export type NearDirectWithdrawalErrorKind =
  | 'FEE_EXCEEDS_AMOUNT'
  | 'DESTINATION_ACCOUNT_MISSING'
  | 'UNSUPPORTED_ASSET'
  | 'INVALID_RECIPIENT'
  | 'MIN_AMOUNT'
  | 'NO_QUOTE'
  | 'QUOTE_REQUEST_FAILED'
  | 'UPSTREAM_UNAVAILABLE'
  | 'UNKNOWN'

export class NearDirectWithdrawalError extends Error {
  readonly kind: NearDirectWithdrawalErrorKind
  readonly providerName?: string
  readonly providerDetails?: string
  readonly accountId?: string
  readonly retryable: boolean

  constructor(args: {
    kind: NearDirectWithdrawalErrorKind
    message: string
    providerName?: string
    providerDetails?: string
    accountId?: string
    retryable?: boolean
    cause?: unknown
  }) {
    super(args.message, { cause: args.cause })
    this.name = 'NearDirectWithdrawalError'
    this.kind = args.kind
    this.providerName = args.providerName
    this.providerDetails = args.providerDetails
    this.accountId = args.accountId
    this.retryable = args.retryable ?? args.kind === 'UPSTREAM_UNAVAILABLE'
  }
}

export function isNearDirectWithdrawalError(
  err: unknown,
): err is NearDirectWithdrawalError {
  return err instanceof NearDirectWithdrawalError
}

function getProviderName(err: unknown): string | undefined {
  if (err instanceof Error && err.name) {
    return err.name
  }

  if (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    typeof err.name === 'string'
  ) {
    return err.name
  }

  return undefined
}

function getProviderMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message
  }

  if (
    typeof err === 'object' &&
    err !== null &&
    'message' in err &&
    typeof err.message === 'string'
  ) {
    return err.message
  }

  return String(err)
}

function getProviderDetails(err: unknown): string | undefined {
  if (
    typeof err === 'object' &&
    err !== null &&
    'details' in err &&
    typeof err.details === 'string'
  ) {
    return err.details
  }

  return undefined
}

function getDestinationAccountId(err: unknown): string | undefined {
  if (
    typeof err === 'object' &&
    err !== null &&
    'accountId' in err &&
    typeof err.accountId === 'string'
  ) {
    return err.accountId
  }

  return undefined
}

export function normalizeNearDirectWithdrawalError(
  err: unknown,
): NearDirectWithdrawalError {
  if (isNearDirectWithdrawalError(err)) {
    return err
  }

  const providerName = getProviderName(err)
  const providerMessage = getProviderMessage(err)
  const providerDetails = getProviderDetails(err)
  const accountId = getDestinationAccountId(err)

  if (providerName === 'FeeExceedsAmountError') {
    return new NearDirectWithdrawalError({
      kind: 'FEE_EXCEEDS_AMOUNT',
      message: providerMessage,
      providerName,
      providerDetails,
      cause: err,
    })
  }

  if (providerName === 'DestinationExplicitNearAccountDoesntExistError') {
    return new NearDirectWithdrawalError({
      kind: 'DESTINATION_ACCOUNT_MISSING',
      message: providerMessage,
      providerName,
      providerDetails,
      accountId,
      cause: err,
    })
  }

  if (providerName === 'UnsupportedAssetIdError') {
    return new NearDirectWithdrawalError({
      kind: 'UNSUPPORTED_ASSET',
      message: providerMessage,
      providerName,
      providerDetails,
      cause: err,
    })
  }

  if (providerName === 'InvalidDestinationAddressForWithdrawalError') {
    return new NearDirectWithdrawalError({
      kind: 'INVALID_RECIPIENT',
      message: providerMessage,
      providerName,
      providerDetails,
      cause: err,
    })
  }

  if (providerName === 'MinWithdrawalAmountError') {
    return new NearDirectWithdrawalError({
      kind: 'MIN_AMOUNT',
      message: providerMessage,
      providerName,
      providerDetails,
      cause: err,
    })
  }

  if (providerName === 'QuoteError') {
    return new NearDirectWithdrawalError({
      kind:
        providerDetails === 'NO_QUOTE' ? 'NO_QUOTE' : 'QUOTE_REQUEST_FAILED',
      message: providerMessage,
      providerName,
      providerDetails,
      cause: err,
    })
  }

  if (UPSTREAM_ERROR_RE.test(providerMessage)) {
    return new NearDirectWithdrawalError({
      kind: 'UPSTREAM_UNAVAILABLE',
      message: providerMessage,
      providerName,
      providerDetails,
      retryable: true,
      cause: err,
    })
  }

  return new NearDirectWithdrawalError({
    kind: 'UNKNOWN',
    message: providerMessage,
    providerName,
    providerDetails,
    cause: err,
  })
}
