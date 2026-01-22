import fs from 'node:fs'
import path from 'node:path'

function stripOptionalQuotes(value: string): string {
  const trimmed = value.trim()
  const isDoubleQuoted = trimmed.startsWith('"') && trimmed.endsWith('"')
  const isSingleQuoted = trimmed.startsWith("'") && trimmed.endsWith("'")
  if (isDoubleQuoted || isSingleQuoted) return trimmed.slice(1, -1)
  return trimmed
}

export function loadDotenv() {
  const envPath = path.resolve(process.cwd(), '.env')
  if (!fs.existsSync(envPath)) return

  const text = fs.readFileSync(envPath, 'utf-8')
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue

    const eq = trimmed.indexOf('=')
    if (eq === -1) continue

    const key = trimmed.slice(0, eq).trim()
    const rawValue = trimmed.slice(eq + 1).trim()
    if (!key) continue
    if (process.env[key] !== undefined) continue

    process.env[key] = stripOptionalQuotes(rawValue)
  }
}

export function getAppDatabaseUrl(): string {
  const url = process.env.APP_DATABASE_URL
  if (!url) {
    throw new Error('Missing `APP_DATABASE_URL` (set it in app/.env)')
  }
  return url
}
