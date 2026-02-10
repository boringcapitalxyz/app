import fs from 'node:fs'
import path from 'node:path'
import nodeProcess from 'node:process'
import { z } from 'zod'

let didLoadDotenv = false

function getRuntimeEnv(): NodeJS.ProcessEnv {
  // In some dev/test bundlers, `process.env` can be shimmed/serialized in a way
  // that doesn't reflect the OS environment. `node:process` reliably gives us
  // the real Node runtime env.
  return nodeProcess.env
}

function stripOptionalQuotes(value: string): string {
  const trimmed = value.trim()
  const isDoubleQuoted = trimmed.startsWith('"') && trimmed.endsWith('"')
  const isSingleQuoted = trimmed.startsWith("'") && trimmed.endsWith("'")
  if (isDoubleQuoted || isSingleQuoted) return trimmed.slice(1, -1)
  return trimmed
}

function loadDotenvIfPresent(): void {
  if (didLoadDotenv) return
  didLoadDotenv = true
  const env = getRuntimeEnv()

  // Vite doesn't always populate server `process.env` with unprefixed vars.
  // Load `.env` files for server-only env vars (APP_JWT_SECRET, etc.) to keep
  // sessions stable across hard refreshes in dev/preview.
  const envPaths = [
    path.resolve(process.cwd(), '.env.local'),
    path.resolve(process.cwd(), '.env'),
  ]

  for (const envPath of envPaths) {
    if (!fs.existsSync(envPath)) continue
    const text = fs.readFileSync(envPath, 'utf-8')

    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue

      const eq = trimmed.indexOf('=')
      if (eq === -1) continue

      const key = trimmed.slice(0, eq).trim()
      const rawValue = trimmed.slice(eq + 1).trim()
      if (!key) continue
      if (env[key] !== undefined) continue

      env[key] = stripOptionalQuotes(rawValue)
    }
  }
}

function optionalTrimmedString() {
  return z.preprocess((v) => {
    if (typeof v !== 'string') return v
    const trimmed = v.trim()
    return trimmed.length ? trimmed : undefined
  }, z.string().min(1).optional())
}

function optionalTrimmedUrl() {
  return z.preprocess((v) => {
    if (typeof v !== 'string') return v
    const trimmed = v.trim()
    return trimmed.length ? trimmed : undefined
  }, z.string().url().optional())
}

function optionalTrimmedInt() {
  return z.preprocess((v) => {
    if (typeof v !== 'string') return v
    const trimmed = v.trim()
    return trimmed.length ? trimmed : undefined
  }, z.coerce.number().int().positive().optional())
}

const serverEnvSchema = z.object({
  APP_DATABASE_URL: optionalTrimmedUrl(),
  APP_JWT_SECRET: optionalTrimmedString(),
  APP_PUBLIC_BASE_URL: optionalTrimmedUrl(),

  ONECLICK_BASE_URL: optionalTrimmedUrl(),
  ONECLICK_API_KEY: optionalTrimmedString(),
  ONECLICK_REFERRAL: optionalTrimmedString(),
  ONECLICK_INTENTS_ACCOUNT: optionalTrimmedString(),
  ONECLICK_DEADLINE_MS: optionalTrimmedInt(),
  ONECLICK_APP_FEE_RECIPIENT: optionalTrimmedString(),
  ONECLICK_APP_FEE_BPS: optionalTrimmedInt(),

  SOLVER_RELAY_BASE_URL: optionalTrimmedUrl(),
  SOLVER_RELAY_API_KEY: optionalTrimmedString(),

  GOOGLE_APPLICATION_CREDENTIALS: optionalTrimmedString(),
  BQ_CREDENTIALS_PATH: optionalTrimmedString(),
  BQ_BILLING_PROJECT: optionalTrimmedString(),
  BQ_DATA_PROJECT: optionalTrimmedString(),
  BQ_DATASET: optionalTrimmedString(),

  FASTNEAR_MAINNET_RPC_URL: optionalTrimmedUrl(),
  FASTNEAR_ARCHIVAL_RPC_URL: optionalTrimmedUrl(),

  COINGECKO_BASE_URL: optionalTrimmedUrl(),
  COINGECKO_PRO_API_KEY: optionalTrimmedString(),

  PIKESPEAK_ENV_FILE: optionalTrimmedString(),
  DB_DATA_CORE_HOST: optionalTrimmedString(),
  DB_DATA_CORE_PORT: optionalTrimmedInt(),
  DB_DATA_USER: optionalTrimmedString(),
  DB_DATA_PASSWORD: optionalTrimmedString(),
  DB_DATA_CORE_NAME: optionalTrimmedString(),
})

export type ServerEnv = z.infer<typeof serverEnvSchema>

let cachedEnv: ServerEnv | null = null

export function getServerEnv(): ServerEnv {
  loadDotenvIfPresent()
  if (cachedEnv) return cachedEnv
  const env = getRuntimeEnv()

  const parsed = serverEnvSchema.safeParse({
    APP_DATABASE_URL: env.APP_DATABASE_URL,
    APP_JWT_SECRET: env.APP_JWT_SECRET,
    APP_PUBLIC_BASE_URL: env.APP_PUBLIC_BASE_URL,

    ONECLICK_BASE_URL: env.ONECLICK_BASE_URL,
    ONECLICK_API_KEY: env.ONECLICK_API_KEY,
    ONECLICK_REFERRAL: env.ONECLICK_REFERRAL,
    ONECLICK_INTENTS_ACCOUNT: env.ONECLICK_INTENTS_ACCOUNT,
    ONECLICK_DEADLINE_MS: env.ONECLICK_DEADLINE_MS,
    ONECLICK_APP_FEE_RECIPIENT: env.ONECLICK_APP_FEE_RECIPIENT,
    ONECLICK_APP_FEE_BPS: env.ONECLICK_APP_FEE_BPS,

    SOLVER_RELAY_BASE_URL: env.SOLVER_RELAY_BASE_URL,
    SOLVER_RELAY_API_KEY: env.SOLVER_RELAY_API_KEY,

    GOOGLE_APPLICATION_CREDENTIALS: env.GOOGLE_APPLICATION_CREDENTIALS,
    BQ_CREDENTIALS_PATH: env.BQ_CREDENTIALS_PATH,
    BQ_BILLING_PROJECT: env.BQ_BILLING_PROJECT,
    BQ_DATA_PROJECT: env.BQ_DATA_PROJECT,
    BQ_DATASET: env.BQ_DATASET,

    FASTNEAR_MAINNET_RPC_URL: env.FASTNEAR_MAINNET_RPC_URL,
    FASTNEAR_ARCHIVAL_RPC_URL: env.FASTNEAR_ARCHIVAL_RPC_URL,

    COINGECKO_BASE_URL: env.COINGECKO_BASE_URL,
    COINGECKO_PRO_API_KEY: env.COINGECKO_PRO_API_KEY,

    PIKESPEAK_ENV_FILE: env.PIKESPEAK_ENV_FILE,
    DB_DATA_CORE_HOST: env.DB_DATA_CORE_HOST,
    DB_DATA_CORE_PORT: env.DB_DATA_CORE_PORT,
    DB_DATA_USER: env.DB_DATA_USER,
    DB_DATA_PASSWORD: env.DB_DATA_PASSWORD,
    DB_DATA_CORE_NAME: env.DB_DATA_CORE_NAME,
  })

  if (!parsed.success) {
    throw new Error(`Invalid server environment:\n${parsed.error.message}`)
  }

  cachedEnv = parsed.data
  return cachedEnv
}

// Test helper: env is cached for runtime perf. Unit/integration tests often need to
// override process.env between suites (e.g. ephemeral DBs).
export function resetServerEnvForTests(): void {
  cachedEnv = null
  didLoadDotenv = false
}
