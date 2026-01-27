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

import { getAppDatabaseUrl, loadDotenv } from './env'

loadDotenv()

const pool = new Pool({
  connectionString: getAppDatabaseUrl(),
  max: 5,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
  application_name: 'basket::migrator',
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
})

const { error, results } = await migrator.migrateToLatest()

for (const r of results ?? []) {
  if (r.status === 'Success') {
    console.log(`✅ ${r.migrationName}`)
  } else if (r.status === 'Error') {
    console.error(`❌ ${r.migrationName}`)
  } else {
    console.log(`➡️  ${r.migrationName} (${r.status})`)
  }
}

await db.destroy()

if (error) {
  console.error(error)
  process.exit(1)
}
