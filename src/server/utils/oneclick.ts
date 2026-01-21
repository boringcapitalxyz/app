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

/**
 * Check if 1Click integration is configured and enabled.
 * Returns false in e2e mode or when ONECLICK_DISABLED is set.
 */
export function isOneClickConfigured(): boolean {
  if (import.meta.env.MODE === 'e2e') return false

  const disabled = process.env.ONECLICK_DISABLED
  if (
    disabled &&
    disabled !== '0' &&
    disabled.toLowerCase() !== 'false' &&
    disabled.toLowerCase() !== 'no'
  ) {
    return false
  }
  const env = getServerEnv()
  return Boolean(env.ONECLICK_BASE_URL && env.ONECLICK_API_KEY)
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
