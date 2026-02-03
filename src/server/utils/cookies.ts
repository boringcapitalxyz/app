export type CookieSameSite = 'Lax' | 'Strict' | 'None'

export function parseCookieHeader(
  header: string | null,
): Record<string, string> {
  if (!header) return {}
  const out: Record<string, string> = {}

  for (const part of header.split(';')) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    const name = trimmed.slice(0, eq).trim()
    if (!name) continue
    const value = trimmed.slice(eq + 1).trim()
    out[name] = decodeURIComponent(value)
  }

  return out
}

export function serializeCookie(
  name: string,
  value: string,
  opts?: {
    path?: string
    httpOnly?: boolean
    secure?: boolean
    sameSite?: CookieSameSite
    maxAge?: number
    expires?: Date
  },
): string {
  const parts: Array<string> = [`${name}=${encodeURIComponent(value)}`]

  if (opts?.path) parts.push(`Path=${opts.path}`)
  if (opts?.httpOnly) parts.push('HttpOnly')
  if (opts?.secure) parts.push('Secure')
  if (opts?.sameSite) parts.push(`SameSite=${opts.sameSite}`)
  if (typeof opts?.maxAge === 'number') parts.push(`Max-Age=${opts.maxAge}`)
  if (opts?.expires) parts.push(`Expires=${opts.expires.toUTCString()}`)

  return parts.join('; ')
}
