import { randomUUID } from 'node:crypto'

import pg from 'pg'

import { loadDotenv } from './env'

const { Client } = pg

function quoteIdent(id: string): string {
  return `"${id.replaceAll('"', '""')}"`
}

function stripConnectionStringOptions(databaseUrl: string): string {
  try {
    const url = new URL(databaseUrl)
    url.searchParams.delete('options')
    return url.toString()
  } catch {
    // Best-effort fallback for non-URL-safe connection strings.
    // Keep it conservative: only try to remove the `options` parameter while
    // preserving other query params if present.
    return databaseUrl
      .replace(/\?options=[^&]*&/g, '?')
      .replace(/&options=[^&]*/g, '')
      .replace(/\?options=[^&]*/g, '')
      .replace(/\?$/g, '')
  }
}

function resetDatabaseEnvUrls(db: EphemeralDatabase): void {
  const base = db.baseUrl
  const matchesBase = (value: string | undefined): boolean => {
    if (!value) return false
    return stripConnectionStringOptions(value) === base
  }

  if (matchesBase(process.env.APP_DATABASE_URL)) {
    process.env.APP_DATABASE_URL = base
  }
  if (matchesBase(process.env.TEST_DATABASE_BASE_URL)) {
    process.env.TEST_DATABASE_BASE_URL = base
  }
}

function deriveAdminUrl(databaseUrl: string): string {
  const url = new URL(stripConnectionStringOptions(databaseUrl))
  url.pathname = '/postgres'
  return url.toString()
}

function deriveDatabaseUrl(baseUrl: string, dbName: string): string {
  const url = new URL(stripConnectionStringOptions(baseUrl))
  url.pathname = `/${encodeURIComponent(dbName)}`
  return url.toString()
}

export type EphemeralDatabase = {
  kind: 'database' | 'schema'
  adminUrl: string
  baseUrl: string
  dbName: string
  databaseUrl: string
}

export type PruneEphemeralSchemasResult = {
  dropped: Array<string>
  failed: Array<{ schema: string; code?: string; message: string }>
}

function resolveBaseDatabaseUrl(): string {
  loadDotenv()

  const raw = process.env.TEST_DATABASE_BASE_URL ?? process.env.APP_DATABASE_URL
  if (!raw) {
    throw new Error(
      'Missing TEST_DATABASE_BASE_URL (or APP_DATABASE_URL). Set it to a postgres:// URL so tests can create ephemeral databases.',
    )
  }
  if (!/^postgres(ql)?:\/\//.test(raw)) {
    throw new Error(
      `Invalid Postgres URL in TEST_DATABASE_BASE_URL/APP_DATABASE_URL: ${raw}`,
    )
  }

  // Tests frequently override APP_DATABASE_URL with an ephemeral schema URL
  // (e.g. `...?options=-c%20search_path=...`). If we re-use that as the base
  // URL for creating the next ephemeral DB/schema, repeated `options=` params
  // can accumulate and point at a schema that has already been dropped.
  return stripConnectionStringOptions(raw)
}

function resolveAdminDatabaseUrl(baseUrl: string): string {
  loadDotenv()

  const raw = process.env.TEST_DATABASE_ADMIN_URL?.trim()
  if (raw?.length) return raw
  return deriveAdminUrl(baseUrl)
}

function buildDbName(prefix: string): string {
  const safePrefix = prefix.replaceAll(/[^a-zA-Z0-9_]/g, '_').slice(0, 24)
  const suffix = randomUUID().replaceAll('-', '').slice(0, 20)
  // Postgres identifiers are max 63 chars.
  return `${safePrefix}_${suffix}`.slice(0, 63)
}

export async function pruneEphemeralSchemas(args?: {
  baseUrl?: string
  prefixes?: Array<string>
}): Promise<PruneEphemeralSchemasResult> {
  const baseUrl = args?.baseUrl ?? resolveBaseDatabaseUrl()
  const prefixes = args?.prefixes?.length
    ? args.prefixes
    : ['bucket_pw_', 'bucket_vitest_', 'debug_pw_']

  const client = new Client({ connectionString: baseUrl })
  await client.connect()

  try {
    const { rows } = await client.query<{ nspname: string }>(`
      SELECT nspname
      FROM pg_namespace
      WHERE nspname NOT LIKE 'pg_%'
        AND nspname <> 'information_schema'
        AND nspname <> 'public'
      ORDER BY nspname
    `)

    const candidates = rows
      .map((r) => r.nspname)
      .filter((name) => prefixes.some((p) => name.startsWith(p)))

    const dropped: Array<string> = []
    const failed: Array<{ schema: string; code?: string; message: string }> = []

    for (const schemaName of candidates) {
      try {
        await client.query(
          `DROP SCHEMA IF EXISTS ${quoteIdent(schemaName)} CASCADE`,
        )
        dropped.push(schemaName)
      } catch (err) {
        const e = err as { code?: unknown; message?: unknown }
        failed.push({
          schema: schemaName,
          code: typeof e.code === 'string' ? e.code : undefined,
          message: typeof e.message === 'string' ? e.message : String(err),
        })
      }
    }

    return { dropped, failed }
  } finally {
    await client.end()
  }
}

export async function createEphemeralDatabase(args: {
  prefix: string
  baseUrl?: string
  adminUrl?: string
}): Promise<EphemeralDatabase> {
  const baseUrl = args.baseUrl ?? resolveBaseDatabaseUrl()
  const adminUrl = args.adminUrl ?? resolveAdminDatabaseUrl(baseUrl)
  const dbName = buildDbName(args.prefix)

  // Prefer a true ephemeral database (best isolation), but fall back to an
  // ephemeral schema when the Postgres user cannot CREATE DATABASE.
  const adminClient = new Client({ connectionString: adminUrl })
  await adminClient.connect()
  try {
    await adminClient.query(`CREATE DATABASE ${quoteIdent(dbName)}`)
    return {
      kind: 'database',
      adminUrl,
      baseUrl,
      dbName,
      databaseUrl: deriveDatabaseUrl(baseUrl, dbName),
    }
  } catch (err) {
    // 42501 = insufficient_privilege
    const code = (err as { code?: unknown } | null)?.code
    if (code !== '42501') throw err
  } finally {
    await adminClient.end()
  }

  const schemaName = dbName
  const baseClient = new Client({ connectionString: baseUrl })
  await baseClient.connect()
  try {
    await baseClient.query(`CREATE SCHEMA ${quoteIdent(schemaName)}`)
  } finally {
    await baseClient.end()
  }

  const url = new URL(stripConnectionStringOptions(baseUrl))
  // Set search_path per connection so migrations/app write into the ephemeral schema.
  // NOTE: avoid URLSearchParams here because it encodes spaces as '+', and `pg`
  // doesn't decode '+' to space in connection string parameters.
  const encodedOptions = encodeURIComponent(`-c search_path=${schemaName}`)
  const nextSearch = url.search.length
    ? `${url.search}&options=${encodedOptions}`
    : `?options=${encodedOptions}`
  url.search = nextSearch

  return {
    kind: 'schema',
    adminUrl,
    baseUrl,
    dbName: schemaName,
    databaseUrl: url.toString(),
  }
}

export async function dropDatabase(db: EphemeralDatabase): Promise<void> {
  if (db.kind === 'schema') {
    const client = new Client({ connectionString: db.baseUrl })
    await client.connect()
    try {
      await client.query(
        `DROP SCHEMA IF EXISTS ${quoteIdent(db.dbName)} CASCADE`,
      )
    } finally {
      await client.end()
    }
    resetDatabaseEnvUrls(db)
    return
  }

  const client = new Client({ connectionString: db.adminUrl })
  await client.connect()
  try {
    // Terminate other sessions so DROP DATABASE succeeds.
    await client.query(
      `
        SELECT pg_terminate_backend(pid)
        FROM pg_stat_activity
        WHERE datname = $1
          AND pid <> pg_backend_pid()
      `,
      [db.dbName],
    )
    await client.query(`DROP DATABASE IF EXISTS ${quoteIdent(db.dbName)}`)
  } finally {
    await client.end()
  }
  resetDatabaseEnvUrls(db)
}
