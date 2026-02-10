import fs from 'node:fs'
import path from 'node:path'

import { Pool } from 'pg'

import { getServerEnv } from '@/server/env'

type DbConfig = {
  host: string
  port: number
  user: string
  password: string
  database: string
}

type RawDbEnv = {
  DB_DATA_CORE_HOST?: string
  DB_DATA_CORE_PORT?: string | number
  DB_DATA_USER?: string
  DB_DATA_PASSWORD?: string
  DB_DATA_CORE_NAME?: string
}

function stripOptionalQuotes(value: string): string {
  const trimmed = value.trim()
  const isDoubleQuoted = trimmed.startsWith('"') && trimmed.endsWith('"')
  const isSingleQuoted = trimmed.startsWith("'") && trimmed.endsWith("'")
  if (isDoubleQuoted || isSingleQuoted) return trimmed.slice(1, -1)
  return trimmed
}

function parseDotenvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {}

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue

    const eq = trimmed.indexOf('=')
    if (eq === -1) continue

    const key = trimmed.slice(0, eq).trim()
    const rawValue = trimmed.slice(eq + 1).trim()
    if (!key) continue

    out[key] = stripOptionalQuotes(rawValue)
  }

  return out
}

function readDotenv(pathname: string): Record<string, string> | null {
  try {
    if (!fs.existsSync(pathname)) return null
    const text = fs.readFileSync(pathname, 'utf-8')
    return parseDotenvFile(text)
  } catch {
    return null
  }
}

function resolveDbConfigFromEnv(raw: RawDbEnv): DbConfig | null {
  const host = raw.DB_DATA_CORE_HOST
  const port = raw.DB_DATA_CORE_PORT ? Number(raw.DB_DATA_CORE_PORT) : 5432
  const user = raw.DB_DATA_USER
  const password = raw.DB_DATA_PASSWORD
  const database = raw.DB_DATA_CORE_NAME ?? 'generalized_indexer'

  if (!host || !user || !password) return null
  if (!Number.isFinite(port) || port <= 0) return null

  return { host, port, user, password, database }
}

function getDbConfig(): DbConfig | null {
  // Use the server env loader so `.env` is available in dev/test even when the
  // runtime/bundler doesn't populate `process.env` with unprefixed vars.
  const env = getServerEnv()
  const direct = resolveDbConfigFromEnv({
    DB_DATA_CORE_HOST: env.DB_DATA_CORE_HOST,
    DB_DATA_CORE_PORT: env.DB_DATA_CORE_PORT,
    DB_DATA_USER: env.DB_DATA_USER,
    DB_DATA_PASSWORD: env.DB_DATA_PASSWORD,
    DB_DATA_CORE_NAME: env.DB_DATA_CORE_NAME,
  })
  if (direct) return direct

  const envFilePath =
    env.PIKESPEAK_ENV_FILE ??
    path.resolve(
      process.cwd(),
      '../../near-contract-parser/server/.env.dev.baremetal',
    )

  const parsed = readDotenv(envFilePath)
  if (!parsed) return null

  return resolveDbConfigFromEnv({
    DB_DATA_CORE_HOST: parsed.DB_DATA_CORE_HOST,
    DB_DATA_CORE_PORT: parsed.DB_DATA_CORE_PORT,
    DB_DATA_USER: parsed.DB_DATA_USER,
    DB_DATA_PASSWORD: parsed.DB_DATA_PASSWORD,
    DB_DATA_CORE_NAME: parsed.DB_DATA_CORE_NAME,
  })
}

let pool: Pool | null = null

export function isPikespeakDbConfigured(): boolean {
  return Boolean(getDbConfig())
}

export function getPikespeakDbPool(): Pool {
  if (pool) return pool

  const cfg = getDbConfig()
  if (!cfg) {
    throw new Error(
      'Pikespeak DB not configured. Set DB_DATA_CORE_HOST/PORT + DB_DATA_USER/PASSWORD (or PIKESPEAK_ENV_FILE).',
    )
  }

  pool = new Pool({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    application_name: 'bucket::app',
    options: '-c jit=off',
  })

  return pool
}
