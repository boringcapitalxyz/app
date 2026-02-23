import { Pool } from 'pg'

import { getServerEnv } from '@/server/env'

type DbDataConfig = {
  host: string
  port: number
  user: string
  password: string
  database: string
}

const DEFAULT_DB_DATA_PORT = 5432
const DEFAULT_DB_DATA_NAME = 'generalized_indexer'

let dbDataPool: Pool | null = null

function resolveDbDataConfig(): DbDataConfig | null {
  const env = getServerEnv()
  const host = env.DB_DATA_CORE_HOST
  const user = env.DB_DATA_USER
  const password = env.DB_DATA_PASSWORD

  if (!host || !user || !password) return null

  const port = env.DB_DATA_CORE_PORT ?? DEFAULT_DB_DATA_PORT
  if (!Number.isFinite(port) || port <= 0) return null

  return {
    host,
    port,
    user,
    password,
    database: env.DB_DATA_CORE_NAME ?? DEFAULT_DB_DATA_NAME,
  }
}

export function isDbDataConfigured(): boolean {
  return Boolean(resolveDbDataConfig())
}

export function getDbDataPool(): Pool {
  if (dbDataPool) return dbDataPool

  const cfg = resolveDbDataConfig()
  if (!cfg) {
    throw new Error(
      'DB_DATA is not configured. Set DB_DATA_CORE_HOST/PORT + DB_DATA_USER/PASSWORD.',
    )
  }

  dbDataPool = new Pool({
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

  return dbDataPool
}
