/**
 * 1Click integration utility functions and constants.
 */

import { getServerEnv } from '@/server/env'

/** Default intents account for 1Click when not configured */
export const ONECLICK_FALLBACK_INTENTS_ACCOUNT = 'pikespeak.near'

/** Default referral for 1Click when not configured */
export const ONECLICK_FALLBACK_REFERRAL = 'pikespeak'

/** Default deadline in milliseconds (30 minutes) for 1Click quotes */
export const ONECLICK_FALLBACK_DEADLINE_MS = 30 * 60 * 1000

export type OneClickAppFee = {
  recipient: string
  fee: number
}

/**
 * Check if 1Click integration is configured and enabled.
 * Note: This project treats 1Click as required for execution flows.
 */
export function isOneClickConfigured(): boolean {
  const env = getServerEnv()
  return Boolean(env.ONECLICK_BASE_URL)
}

/**
 * Get default configuration values for 1Click integration.
 * Falls back to hardcoded defaults if environment variables are not set.
 */
export function getOneClickDefaults(): {
  intentsAccount: string
  referral: string
  deadlineMs: number
} {
  const env = getServerEnv()
  return {
    intentsAccount:
      env.ONECLICK_INTENTS_ACCOUNT ?? ONECLICK_FALLBACK_INTENTS_ACCOUNT,
    referral: env.ONECLICK_REFERRAL ?? ONECLICK_FALLBACK_REFERRAL,
    deadlineMs: env.ONECLICK_DEADLINE_MS ?? ONECLICK_FALLBACK_DEADLINE_MS,
  }
}

export function getOneClickAppFees(): Array<OneClickAppFee> | undefined {
  const env = getServerEnv()

  const recipient = env.ONECLICK_APP_FEE_RECIPIENT?.trim()
  const fee = env.ONECLICK_APP_FEE_BPS

  if (!recipient || !fee) return undefined

  if (!Number.isFinite(fee) || fee <= 0 || fee > 10_000) {
    throw new Error(
      `Invalid ONECLICK_APP_FEE_BPS: expected an int in [1, 10000], got ${String(
        fee,
      )}`,
    )
  }

  return [{ recipient, fee }]
}
