import pg from 'pg'

import { getAppDatabaseUrl, loadDotenv } from './env'

function quoteIdent(id: string): string {
  return `"${id.replaceAll('"', '""')}"`
}

loadDotenv()

const appUrl = new URL(getAppDatabaseUrl())
const dbName =
  decodeURIComponent(appUrl.pathname.replace(/^\//, '')) || 'basket'

const adminUrl = new URL(appUrl.toString())
adminUrl.pathname = '/postgres'

const { Client } = pg
const client = new Client({ connectionString: adminUrl.toString() })

try {
  await client.connect()

  const exists = await client.query<{ ok: number }>(
    `SELECT 1 AS ok FROM pg_database WHERE datname = $1`,
    [dbName],
  )

  if (exists.rowCount && exists.rowCount > 0) {
    console.log(`Database already exists: ${dbName}`)
  } else {
    await client.query(`CREATE DATABASE ${quoteIdent(dbName)}`)
    console.log(`Created database: ${dbName}`)
  }
} finally {
  await client.end()
}
