import * as fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  FileMigrationProvider,
  Kysely,
  Migrator,
  PostgresDialect,
} from 'kysely'
import { Pool } from 'pg'

export async function runMigrations(args: {
  databaseUrl: string
  migrationTableSchema?: string
  log?: (line: string) => void
}): Promise<void> {
  const pool = new Pool({
    connectionString: args.databaseUrl,
    max: 2,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    application_name: 'bucket::migrator',
  })

  const db = new Kysely({
    dialect: new PostgresDialect({ pool }),
  })

  const __dirname = path.dirname(fileURLToPath(import.meta.url))
  const migrationFolder = path.resolve(
    __dirname,
    '../../src/server/db/migrations',
  )

  const migrator = new Migrator({
    db,
    provider: new FileMigrationProvider({
      fs,
      path,
      migrationFolder,
    }),
    migrationTableSchema: args.migrationTableSchema,
  })

  const { error, results } = await migrator.migrateToLatest()

  for (const r of results ?? []) {
    const line =
      r.status === 'Success'
        ? `OK ${r.migrationName}`
        : r.status === 'Error'
          ? `ERR ${r.migrationName}`
          : `SKIP ${r.migrationName} (${r.status})`
    args.log?.(line)
  }

  await db.destroy()

  if (error) throw error
}
