import type {
  AppTransportMetadata,
  DomainReasonMap,
  ErrorDomain,
} from './types'

type AppErrorCatalogEntry = {
  userMessage: string
  retryable?: boolean
  transport?: AppTransportMetadata
}

type AppErrorCatalog = {
  [D in ErrorDomain]: Record<DomainReasonMap[D], AppErrorCatalogEntry>
}

export const APP_ERROR_CATALOG = {
  AUTH: {
    LOGIN_REQUIRED: {
      userMessage: 'Sign in to continue.',
      transport: { trpcCode: 'UNAUTHORIZED', httpStatus: 401 },
    },
    CHALLENGE_EXPIRED: {
      userMessage: 'Your sign-in challenge expired. Try again.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    CHALLENGE_WALLET_MISMATCH: {
      userMessage: 'The selected wallet does not match this challenge.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    INVALID_SIGNATURE: {
      userMessage: 'Signature verification failed. Try again.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    ACCESS_KEY_VERIFICATION_UNAVAILABLE: {
      userMessage: 'Signature verification is temporarily unavailable.',
      retryable: true,
      transport: { trpcCode: 'SERVICE_UNAVAILABLE', httpStatus: 503 },
    },
    SIGNING_PAYLOAD_INVALID: {
      userMessage: 'The signing request is invalid.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    VIEW_MODE_READ_ONLY: {
      userMessage: 'Wallet actions are disabled in view-only mode.',
      transport: { trpcCode: 'FORBIDDEN', httpStatus: 403 },
    },
  },
  VALIDATION: {
    FIELD_REQUIRED: {
      userMessage: 'Please complete the required fields.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    FIELD_INVALID: {
      userMessage: 'Please correct the highlighted fields.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    AMOUNT_REQUIRED: {
      userMessage: 'Enter an amount to continue.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    AMOUNT_INVALID: {
      userMessage: 'Enter a valid amount.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    AMOUNT_NON_POSITIVE: {
      userMessage: 'Amount must be greater than zero.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    INVALID_DECIMALS: {
      userMessage: 'Token decimals are invalid.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    INVALID_DECIMAL_STRING: {
      userMessage: 'Enter a valid decimal amount.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    INVALID_SIGNATURE_PAYLOAD: {
      userMessage: 'The signing payload is invalid.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    TOO_MANY_DECIMAL_PLACES: {
      userMessage: 'Amount has too many decimal places.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    SNAPSHOT_COMPONENTS_DUPLICATE: {
      userMessage: 'Snapshot components must be unique.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    SNAPSHOT_COMPONENTS_MISMATCH: {
      userMessage: 'Snapshot components do not match the bucket.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    WEIGHTS_TOTAL_INVALID: {
      userMessage: 'Weights must add up to 100%.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
  },
  BUCKET: {
    NOT_FOUND: {
      userMessage: 'Bucket not found.',
      transport: { trpcCode: 'NOT_FOUND', httpStatus: 404 },
    },
    ID_CONFLICT: {
      userMessage: 'Bucket id is already in use.',
      transport: { trpcCode: 'CONFLICT', httpStatus: 409 },
    },
    COMPONENT_ALIAS_UNRESOLVED: {
      userMessage: 'One or more bucket components could not be resolved.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    COMPONENT_DUPLICATE: {
      userMessage: 'Bucket components must be unique.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    COMPONENT_TOKEN_UNAVAILABLE: {
      userMessage: 'One or more bucket tokens are unavailable.',
      retryable: true,
      transport: { trpcCode: 'SERVICE_UNAVAILABLE', httpStatus: 503 },
    },
    WEIGHTS_TOTAL_INVALID: {
      userMessage: 'Bucket weights must add up to 100%.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
  },
  INVESTMENT: {
    NOT_FOUND: {
      userMessage: 'Investment not found.',
      transport: { trpcCode: 'NOT_FOUND', httpStatus: 404 },
    },
    OWNER_MISMATCH: {
      userMessage: 'This investment belongs to a different account.',
      transport: { trpcCode: 'FORBIDDEN', httpStatus: 403 },
    },
    STATE_OPEN_REQUIRED: {
      userMessage: 'This action requires an open investment.',
      transport: { trpcCode: 'PRECONDITION_FAILED', httpStatus: 412 },
    },
    STATE_RUNNING_REQUIRED: {
      userMessage: 'This action requires a running investment.',
      transport: { trpcCode: 'PRECONDITION_FAILED', httpStatus: 412 },
    },
    STATE_NOT_CLOSABLE: {
      userMessage: 'This investment cannot be closed right now.',
      transport: { trpcCode: 'PRECONDITION_FAILED', httpStatus: 412 },
    },
    STATE_CHANGED: {
      userMessage: 'Investment state changed. Refresh and try again.',
      transport: { trpcCode: 'PRECONDITION_FAILED', httpStatus: 412 },
    },
  },
  ORDER: {
    NOT_FOUND: {
      userMessage: 'Order not found.',
      transport: { trpcCode: 'NOT_FOUND', httpStatus: 404 },
    },
    ONECLICK_REQUIRED: {
      userMessage: 'This order was not created via 1Click.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    ALREADY_IN_PROGRESS: {
      userMessage: 'An order is already in progress.',
      transport: { trpcCode: 'CONFLICT', httpStatus: 409 },
    },
    REBALANCE_NOT_NEEDED: {
      userMessage: 'Investment is already aligned; no rebalance is needed.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    REBALANCE_UNROUTABLE: {
      userMessage: 'Unable to route a meaningful rebalance right now.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    PREPARED_DRAFT_NOT_FOUND: {
      userMessage: 'Prepared order not found. Review again.',
      transport: { trpcCode: 'NOT_FOUND', httpStatus: 404 },
    },
    PREPARED_DRAFT_INVALID_INTERNAL: {
      userMessage: 'Prepared order could not be loaded.',
      transport: { trpcCode: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
    PREPARED_DRAFT_EXPIRED: {
      userMessage: 'Prepared order expired. Review again.',
      transport: { trpcCode: 'PRECONDITION_FAILED', httpStatus: 412 },
    },
    QUOTE_EXPIRED: {
      userMessage: 'Quote expired. Review again.',
      transport: { trpcCode: 'PRECONDITION_FAILED', httpStatus: 412 },
    },
    NONCE_ALREADY_USED: {
      userMessage: 'This request was already submitted.',
      transport: { trpcCode: 'CONFLICT', httpStatus: 409 },
    },
    PUBLISH_AMBIGUOUS: {
      userMessage:
        'Submission status is uncertain. Retry to resume the existing draft.',
      retryable: true,
      transport: { trpcCode: 'GATEWAY_TIMEOUT', httpStatus: 504 },
    },
    NO_NONZERO_LEGS: {
      userMessage: 'There is nothing to execute for this order.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    INVALID_BUCKET_LEG_MAPPING_INTERNAL: {
      userMessage: 'Order could not be prepared.',
      transport: { trpcCode: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
    INVALID_EXIT_LEG_MAPPING_INTERNAL: {
      userMessage: 'Order could not be prepared.',
      transport: { trpcCode: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
    MISSING_QUOTE_LEG_INTERNAL: {
      userMessage: 'Order could not be prepared.',
      transport: { trpcCode: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
    FUNDING_ALLOCATIONS_MISSING: {
      userMessage: 'Funding allocations are required for this order.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    SIGNATURE_INVALID: {
      userMessage: 'Signature verification failed. Try again.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    PUBLISH_NETWORK_ERROR: {
      userMessage: 'Publishing failed. Try again.',
      retryable: true,
      transport: { trpcCode: 'SERVICE_UNAVAILABLE', httpStatus: 503 },
    },
    BALANCE_INSUFFICIENT: {
      userMessage: 'Balance is insufficient to continue.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
  },
  QUOTE: {
    REQUEST_FAILED: {
      userMessage: 'Quote request failed. Try again.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    ROUTE_AMOUNT_TOO_SMALL: {
      userMessage: 'Amount is too small for one or more routes.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    NO_LIQUIDITY: {
      userMessage: 'No liquidity is available for one or more routes.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    UPSTREAM_UNAVAILABLE: {
      userMessage: 'Quote service is temporarily unavailable.',
      retryable: true,
      transport: { trpcCode: 'SERVICE_UNAVAILABLE', httpStatus: 503 },
    },
    RATE_LIMITED: {
      userMessage: 'Quote service is rate limited. Try again shortly.',
      retryable: true,
      transport: { trpcCode: 'TOO_MANY_REQUESTS', httpStatus: 429 },
    },
    DEPOSIT_ADDRESS_MISSING_INTERNAL: {
      userMessage: 'Quote response is incomplete.',
      transport: { trpcCode: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
    RESPONSE_MISSING_INTERNAL: {
      userMessage: 'Quote response is incomplete.',
      transport: { trpcCode: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
  },
  DEPOSIT: {
    TRANSFER_ASSET_UNSUPPORTED: {
      userMessage: 'This deposit asset is not supported.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
  },
  WITHDRAW: {
    RECIPIENT_REQUIRED: {
      userMessage: 'Recipient is required.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    RECIPIENT_INVALID: {
      userMessage: 'Recipient is invalid.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    ORIGIN_ASSET_UNSUPPORTED: {
      userMessage: 'This origin asset is not supported for withdraw.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    DESTINATION_ASSET_UNSUPPORTED: {
      userMessage: 'This destination asset is not supported for withdraw.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    DESTINATION_CHAIN_UNKNOWN: {
      userMessage: 'Destination chain is required.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    DESTINATION_CHAIN_UNSUPPORTED: {
      userMessage: 'Destination chain is not supported.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    INTENTS_BALANCE_INSUFFICIENT: {
      userMessage: 'Balance is insufficient to withdraw.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    NEAR_DIRECT_MIN_AMOUNT: {
      userMessage: 'Withdraw amount is below the minimum bridge amount.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    NEAR_DIRECT_STORAGE_FEE_EXCEEDS_AMOUNT: {
      userMessage: 'Withdraw amount is too small after storage fees.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
  },
  WALLET: {
    NOT_CONNECTED: {
      userMessage: 'Connect your wallet to continue.',
      transport: { trpcCode: 'UNAUTHORIZED', httpStatus: 401 },
    },
    PROVIDER_NOT_READY: {
      userMessage: 'Wallet provider is not ready.',
      retryable: true,
      transport: { trpcCode: 'SERVICE_UNAVAILABLE', httpStatus: 503 },
    },
    CHAIN_UNSUPPORTED: {
      userMessage: 'This wallet chain is not supported.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    CHAIN_ADDRESS_REQUIRED: {
      userMessage: 'A wallet address is required for this chain.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    CONNECTED_ACCOUNT_MISMATCH: {
      userMessage: 'Connected wallet does not match the active account.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    SIGN_REJECTED: {
      userMessage: 'Signature rejected. Review and try again.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    SIGN_FAILED: {
      userMessage: 'Wallet signing failed. Try again.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    PASSKEY_NOT_FOUND: {
      userMessage: 'Passkey not found.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    PASSKEY_NOT_LINKED: {
      userMessage: 'Passkey is not linked to this account.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    PASSKEY_UNSUPPORTED_ENVIRONMENT: {
      userMessage: 'Passkeys are not supported in this environment.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    TRANSFER_ASSET_UNSUPPORTED: {
      userMessage: 'This transfer asset is not supported.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    ASSET_ID_INVALID: {
      userMessage: 'Asset id is invalid.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    BALANCE_QUERY_FAILED: {
      userMessage: 'Balance lookup failed. Try again.',
      retryable: true,
      transport: { trpcCode: 'SERVICE_UNAVAILABLE', httpStatus: 503 },
    },
    BALANCE_UNAVAILABLE: {
      userMessage: 'Balance is temporarily unavailable.',
      retryable: true,
      transport: { trpcCode: 'SERVICE_UNAVAILABLE', httpStatus: 503 },
    },
    RATE_LIMITED: {
      userMessage: 'Wallet provider is rate limited. Try again shortly.',
      retryable: true,
      transport: { trpcCode: 'TOO_MANY_REQUESTS', httpStatus: 429 },
    },
    UPSTREAM_RESPONSE_INVALID_INTERNAL: {
      userMessage: 'Wallet provider returned an invalid response.',
      transport: { trpcCode: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
    SIGNING_REQUEST_INVALID_INTERNAL: {
      userMessage: 'Signing request is invalid.',
      transport: { trpcCode: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
    ACTION_BLOCKED_READ_ONLY: {
      userMessage: 'Wallet actions are disabled in view-only mode.',
      transport: { trpcCode: 'FORBIDDEN', httpStatus: 403 },
    },
    MULTI_TX_UNSUPPORTED: {
      userMessage: 'This wallet cannot sign the required transactions.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    RPC_HTTP_ERROR: {
      userMessage: 'Wallet RPC request failed.',
      retryable: true,
      transport: { trpcCode: 'SERVICE_UNAVAILABLE', httpStatus: 503 },
    },
    RPC_RESPONSE_INVALID: {
      userMessage: 'Wallet RPC response was invalid.',
      transport: { trpcCode: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
    STORAGE_REGISTRATION_REQUIRED: {
      userMessage: 'Storage registration is required for this token.',
      transport: { trpcCode: 'PRECONDITION_FAILED', httpStatus: 412 },
    },
    STORAGE_DEPOSIT_INSUFFICIENT: {
      userMessage: 'Balance is too low to cover storage deposit.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    CONNECTOR_INIT_FAILED: {
      userMessage: 'Wallet connection is unavailable right now.',
      retryable: true,
      transport: { trpcCode: 'SERVICE_UNAVAILABLE', httpStatus: 503 },
    },
    ADDRESS_INVALID: {
      userMessage: 'Wallet address is invalid.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
  },
  MARKET_DATA: {
    RATE_LIMITED: {
      userMessage: 'Market data is rate limited. Try again shortly.',
      retryable: true,
      transport: { trpcCode: 'TOO_MANY_REQUESTS', httpStatus: 429 },
    },
    NO_DATA: {
      userMessage: 'Market data is unavailable for this selection.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    NO_MAPPING: {
      userMessage: 'Market data mapping is unavailable for this selection.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    INVALID_BUCKET_WEIGHTS: {
      userMessage: 'Bucket weights are invalid for market data.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    NO_OVERLAP: {
      userMessage: 'No overlapping market data is available.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    UPSTREAM_UNAVAILABLE: {
      userMessage: 'Market data provider is temporarily unavailable.',
      retryable: true,
      transport: { trpcCode: 'SERVICE_UNAVAILABLE', httpStatus: 503 },
    },
    INVALID_BASE_PRICE: {
      userMessage: 'Base price data is invalid.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
  },
  TRANSPORT: {
    METHOD_NOT_ALLOWED: {
      userMessage: 'Method not allowed.',
      transport: { trpcCode: 'METHOD_NOT_SUPPORTED', httpStatus: 405 },
    },
    JSON_RPC_REQUEST_INVALID: {
      userMessage: 'Invalid JSON-RPC request.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    JSON_RPC_BODY_MISSING: {
      userMessage: 'Missing JSON-RPC body.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    JSON_RPC_BODY_INVALID: {
      userMessage: 'Invalid JSON-RPC body.',
      transport: {
        trpcCode: 'BAD_REQUEST',
        httpStatus: 400,
        jsonRpcCode: -32700,
      },
    },
    JSON_RPC_METHOD_MISSING: {
      userMessage: 'Missing JSON-RPC method.',
      transport: { trpcCode: 'BAD_REQUEST', httpStatus: 400 },
    },
    JSON_RPC_UPSTREAM_ERROR: {
      userMessage: 'Upstream JSON-RPC request failed.',
      retryable: true,
      transport: { trpcCode: 'BAD_GATEWAY', httpStatus: 502 },
    },
    REQUEST_TIMEOUT: {
      userMessage: 'Request timed out.',
      retryable: true,
      transport: { trpcCode: 'TIMEOUT', httpStatus: 408 },
    },
    UPSTREAM_UNAVAILABLE: {
      userMessage: 'Upstream service is temporarily unavailable.',
      retryable: true,
      transport: { trpcCode: 'SERVICE_UNAVAILABLE', httpStatus: 503 },
    },
  },
  CONFIG: {
    ONECLICK_NOT_CONFIGURED: {
      userMessage: 'Order routing is not configured right now.',
      transport: { trpcCode: 'PRECONDITION_FAILED', httpStatus: 412 },
    },
    ONECLICK_APP_FEE_INVALID: {
      userMessage: 'Order routing fees are misconfigured.',
      transport: { trpcCode: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
    SERVER_ENV_INVALID: {
      userMessage: 'Server configuration is invalid.',
      transport: { trpcCode: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
    CLIENT_ENV_INVALID: {
      userMessage: 'Client configuration is invalid.',
      transport: { trpcCode: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
    APP_DATABASE_URL_MISSING: {
      userMessage: 'Database configuration is missing.',
      transport: { trpcCode: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
    APP_DATABASE_URL_INVALID: {
      userMessage: 'Database configuration is invalid.',
      transport: { trpcCode: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
  },
  SYSTEM: {
    UNEXPECTED: {
      userMessage: 'Something went wrong. Try again.',
      retryable: true,
      transport: { trpcCode: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
    INVARIANT_VIOLATION_INTERNAL: {
      userMessage: 'Something went wrong. Try again.',
      transport: { trpcCode: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
    INVALID_PREPARED_DRAFT_PAYLOAD_INTERNAL: {
      userMessage: 'Something went wrong. Review again.',
      transport: { trpcCode: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
    DB_INIT_FAILED: {
      userMessage: 'Database initialization failed.',
      transport: { trpcCode: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
    ORDER_STATUS_SYNC_FAILED: {
      userMessage: 'Order status sync failed.',
      retryable: true,
      transport: { trpcCode: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
    PORTFOLIO_LEDGER_SYNC_FAILED: {
      userMessage: 'Portfolio sync failed.',
      retryable: true,
      transport: { trpcCode: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
    RENDER_FAILED: {
      userMessage: 'Rendering failed.',
      transport: { trpcCode: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
  },
} satisfies AppErrorCatalog

export function getAppErrorCatalogEntry<TDomain extends ErrorDomain>(args: {
  domain: TDomain
  reason: DomainReasonMap[TDomain]
}): AppErrorCatalogEntry {
  return (
    APP_ERROR_CATALOG[args.domain] as Record<
      DomainReasonMap[TDomain],
      AppErrorCatalogEntry
    >
  )[args.reason]
}

export function buildUnitsValidationUserMessage(args: {
  reason: Extract<
    DomainReasonMap['VALIDATION'],
    'INVALID_DECIMALS' | 'INVALID_DECIMAL_STRING' | 'TOO_MANY_DECIMAL_PLACES'
  >
  maxDecimalPlaces?: number
}): string {
  if (
    args.reason === 'TOO_MANY_DECIMAL_PLACES' &&
    typeof args.maxDecimalPlaces === 'number'
  ) {
    return `Amount has too many decimal places (max ${args.maxDecimalPlaces}).`
  }

  return getAppErrorCatalogEntry({
    domain: 'VALIDATION',
    reason: args.reason,
  }).userMessage
}
