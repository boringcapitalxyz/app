import type {
  PublicAppError,
  PublicDebugContext,
  WalletReason,
} from '@/shared/errors'

import {
  createClientAppError,
  normalizeAppError,
  toAppErrorError,
} from '@/client/integrations/trpc/appError'

type WalletErrorFallback = {
  reason: WalletReason
  userMessage?: string
  debug?: Partial<PublicDebugContext>
}

export function createWalletAppError(
  args: WalletErrorFallback,
): PublicAppError {
  return createClientAppError({
    domain: 'WALLET',
    reason: args.reason,
    userMessage: args.userMessage,
    debug: args.debug,
  })
}

export function normalizeWalletError(
  error: unknown,
  fallback?: WalletErrorFallback,
): PublicAppError {
  const normalized = normalizeAppError(error)
  if (
    fallback &&
    normalized.machine.domain === 'SYSTEM' &&
    normalized.machine.reason === 'UNEXPECTED'
  ) {
    return createWalletAppError(fallback)
  }
  return normalized
}

export function toWalletError(
  error: unknown,
  fallback?: WalletErrorFallback,
): Error & { appError: PublicAppError } {
  return toAppErrorError(normalizeWalletError(error, fallback))
}
