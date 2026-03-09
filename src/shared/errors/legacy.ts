import { createMachineReason } from './types'
import type { ErrorDomain, MachineReason, PublicDebugContext } from './types'

type LegacyMachineMatch<TDomain extends ErrorDomain = ErrorDomain> = {
  machine: MachineReason<TDomain>
  debug?: Partial<PublicDebugContext>
}

const SIGN_REJECT_RE =
  /user rejected|rejected the request|denied|declined|cancelled|canceled/i
const PUBLISH_DUPLICATE_RE =
  /nonce[_\s-]?used|already[_\s-]?used|duplicate|already submitted|already published/i
const AMBIGUOUS_PUBLISH_RE =
  /timeout|timed out|network|relay unavailable|failed to fetch|gateway|temporarily unavailable|connection reset|econnreset|etimedout/i

export function inferLegacyMachineFromMessage(
  message: string,
): LegacyMachineMatch | null {
  const trimmed = message.trim()
  if (!trimmed) return null

  if (
    /login required|sign in to continue|verify your connected wallet/i.test(
      trimmed,
    )
  ) {
    return {
      machine: createMachineReason({
        domain: 'AUTH',
        reason: 'LOGIN_REQUIRED',
      }),
    }
  }

  if (/view[-\s]?only|read[-\s]?only/i.test(trimmed)) {
    return {
      machine: createMachineReason({
        domain: 'AUTH',
        reason: 'VIEW_MODE_READ_ONLY',
      }),
    }
  }

  if (SIGN_REJECT_RE.test(trimmed)) {
    return {
      machine: createMachineReason({
        domain: 'WALLET',
        reason: 'SIGN_REJECTED',
      }),
    }
  }

  if (PUBLISH_DUPLICATE_RE.test(trimmed)) {
    return {
      machine: createMachineReason({
        domain: 'ORDER',
        reason: 'NONCE_ALREADY_USED',
      }),
    }
  }

  if (AMBIGUOUS_PUBLISH_RE.test(trimmed)) {
    return {
      machine: createMachineReason({
        domain: 'ORDER',
        reason: 'PUBLISH_AMBIGUOUS',
      }),
      debug: { retryable: true },
    }
  }

  if (/quote expired/i.test(trimmed)) {
    return {
      machine: createMachineReason({
        domain: 'ORDER',
        reason: 'QUOTE_EXPIRED',
      }),
    }
  }

  if (/already in progress/i.test(trimmed)) {
    return {
      machine: createMachineReason({
        domain: 'ORDER',
        reason: 'ALREADY_IN_PROGRESS',
      }),
    }
  }

  if (/prepared order not found|prepared draft not found/i.test(trimmed)) {
    return {
      machine: createMachineReason({
        domain: 'ORDER',
        reason: 'PREPARED_DRAFT_NOT_FOUND',
      }),
    }
  }

  if (/order not found/i.test(trimmed)) {
    return {
      machine: createMachineReason({
        domain: 'ORDER',
        reason: 'NOT_FOUND',
      }),
    }
  }

  if (/investment not found/i.test(trimmed)) {
    return {
      machine: createMachineReason({
        domain: 'INVESTMENT',
        reason: 'NOT_FOUND',
      }),
    }
  }

  if (/bucket not found/i.test(trimmed)) {
    return {
      machine: createMachineReason({
        domain: 'BUCKET',
        reason: 'NOT_FOUND',
      }),
    }
  }

  if (
    /amount too small|too low for bridge|failed to get quote|below minimum/i.test(
      trimmed,
    )
  ) {
    return {
      machine: createMachineReason({
        domain: 'QUOTE',
        reason: 'ROUTE_AMOUNT_TOO_SMALL',
      }),
    }
  }

  if (/no liquidity/i.test(trimmed)) {
    const symbolMatch = trimmed.match(
      /no liquidity is currently available for:\s*(?<symbols>[^.]+)/i,
    )
    const symbols = symbolMatch?.groups?.symbols
      .split(',')
      .map((symbol) => symbol.trim())
      .filter(Boolean)
    return {
      machine: createMachineReason({
        domain: 'QUOTE',
        reason: 'NO_LIQUIDITY',
      }),
      debug: symbols?.length ? { liquiditySymbols: symbols } : undefined,
    }
  }

  if (/quote service|quote unavailable|upstream unavailable/i.test(trimmed)) {
    return {
      machine: createMachineReason({
        domain: 'QUOTE',
        reason: 'UPSTREAM_UNAVAILABLE',
      }),
      debug: { retryable: true },
    }
  }

  if (/rate.?limit/i.test(trimmed)) {
    return {
      machine: createMachineReason({
        domain: 'TRANSPORT',
        reason: 'UPSTREAM_UNAVAILABLE',
      }),
      debug: { retryable: true },
    }
  }

  if (/invalid decimals/i.test(trimmed)) {
    return {
      machine: createMachineReason({
        domain: 'VALIDATION',
        reason: 'INVALID_DECIMALS',
      }),
    }
  }

  if (/expected a decimal string/i.test(trimmed)) {
    return {
      machine: createMachineReason({
        domain: 'VALIDATION',
        reason: 'INVALID_DECIMAL_STRING',
      }),
    }
  }

  if (/too many decimal places/i.test(trimmed)) {
    return {
      machine: createMachineReason({
        domain: 'VALIDATION',
        reason: 'TOO_MANY_DECIMAL_PLACES',
      }),
    }
  }

  if (/amount must be > 0|amount must be greater than 0/i.test(trimmed)) {
    return {
      machine: createMachineReason({
        domain: 'VALIDATION',
        reason: 'AMOUNT_NON_POSITIVE',
      }),
    }
  }

  if (/recipient.*required/i.test(trimmed)) {
    return {
      machine: createMachineReason({
        domain: 'WITHDRAW',
        reason: 'RECIPIENT_REQUIRED',
      }),
    }
  }

  if (/recipient.*valid|valid near account/i.test(trimmed)) {
    return {
      machine: createMachineReason({
        domain: 'WITHDRAW',
        reason: 'RECIPIENT_INVALID',
      }),
    }
  }

  if (
    /oneclick.*not configured|1click.*not configured|order routing is not configured/i.test(
      trimmed,
    )
  ) {
    return {
      machine: createMachineReason({
        domain: 'CONFIG',
        reason: 'ONECLICK_NOT_CONFIGURED',
      }),
    }
  }

  if (/depositaddress/i.test(trimmed)) {
    return {
      machine: createMachineReason({
        domain: 'QUOTE',
        reason: 'DEPOSIT_ADDRESS_MISSING_INTERNAL',
      }),
    }
  }

  return null
}
