import { z } from 'zod'

/**
 * Schema for client-side environment variables.
 * All VITE_* variables are exposed to the client at build time.
 */
const clientEnvSchema = z.object({
  /**
   * WalletConnect project ID for wallet integrations.
   * Required for WalletConnect-based wallets (EVM, Solana WalletConnect adapter).
   * Get one at https://cloud.walletconnect.com/
   */
  VITE_WALLETCONNECT_PROJECT_ID: z.string().min(1).optional(),
})

export type ClientEnv = z.infer<typeof clientEnvSchema>

let cachedEnv: ClientEnv | null = null

export const DEFAULT_SOLANA_RPC_ENDPOINT = 'https://api.mainnet-beta.solana.com'

function normalizeOptionalEnvValue(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length ? trimmed : undefined
}

/**
 * Get validated client environment variables.
 * Throws if validation fails.
 */
export function getClientEnv(): ClientEnv {
  if (cachedEnv) return cachedEnv

  const raw = {
    VITE_WALLETCONNECT_PROJECT_ID: normalizeOptionalEnvValue(
      import.meta.env.VITE_WALLETCONNECT_PROJECT_ID,
    ),
  }

  const parsed = clientEnvSchema.safeParse(raw)

  if (!parsed.success) {
    console.error('Invalid client environment:', parsed.error.format())
    throw new Error(`Invalid client environment:\n${parsed.error.message}`)
  }

  cachedEnv = parsed.data
  return cachedEnv
}

// Export individual env vars for convenience
// These are evaluated lazily to avoid issues during SSR/build
export const clientEnv = {
  get WALLETCONNECT_PROJECT_ID() {
    return getClientEnv().VITE_WALLETCONNECT_PROJECT_ID
  },
  get SOLANA_RPC_ENDPOINT() {
    // Browser Solana RPC requests should always go through the app proxy.
    if (typeof window !== 'undefined') {
      return new URL('/api/solana-rpc', window.location.origin).toString()
    }

    return DEFAULT_SOLANA_RPC_ENDPOINT
  },
}
