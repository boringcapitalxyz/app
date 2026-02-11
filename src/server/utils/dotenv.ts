export function stripOptionalQuotes(value: string): string {
  const trimmed = value.trim()
  const isDoubleQuoted = trimmed.startsWith('"') && trimmed.endsWith('"')
  const isSingleQuoted = trimmed.startsWith("'") && trimmed.endsWith("'")
  if (isDoubleQuoted || isSingleQuoted) return trimmed.slice(1, -1)
  return trimmed
}

export function parseDotenvText(
  text: string,
): Array<[key: string, value: string]> {
  const entries: Array<[string, string]> = []

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue

    const eq = trimmed.indexOf('=')
    if (eq === -1) continue

    const key = trimmed.slice(0, eq).trim()
    const rawValue = trimmed.slice(eq + 1).trim()
    if (!key) continue

    entries.push([key, stripOptionalQuotes(rawValue)])
  }

  return entries
}

export function parseDotenvObject(text: string): Record<string, string> {
  const out: Record<string, string> = {}

  for (const [key, value] of parseDotenvText(text)) {
    out[key] = value
  }

  return out
}
