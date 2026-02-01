import fs from 'node:fs'

function stripQuotes(value: string): string {
  const v = value.trim()
  if (
    (v.startsWith('"') && v.endsWith('"')) ||
    (v.startsWith("'") && v.endsWith("'"))
  ) {
    return v.slice(1, -1)
  }
  return v
}

function parseDotenv(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue

    const eq = line.indexOf('=')
    if (eq === -1) continue

    const key = line.slice(0, eq).trim()
    const value = stripQuotes(line.slice(eq + 1))
    if (!key) continue

    out[key] = value
  }
  return out
}

export function loadDotenvFiles(paths: Array<string>) {
  const files = paths.filter((p) => fs.existsSync(p))
  const merged: Record<string, string> = {}

  for (const file of files) {
    const parsed = parseDotenv(fs.readFileSync(file, 'utf8'))
    Object.assign(merged, parsed)
  }

  // Do not override explicit env vars provided by the shell/CI.
  for (const [key, value] of Object.entries(merged)) {
    if (typeof process.env[key] === 'undefined') {
      process.env[key] = value
    }
  }
}
