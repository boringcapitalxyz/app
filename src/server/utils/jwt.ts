import { createHmac, timingSafeEqual } from 'node:crypto'

type JsonObject = Record<string, unknown>

function base64UrlEncode(input: string | Uint8Array): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf-8') : input
  return Buffer.from(buf)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
}

function base64UrlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/')
  const padLength = (4 - (normalized.length % 4)) % 4
  const padded = `${normalized}${'='.repeat(padLength)}`
  return Buffer.from(padded, 'base64')
}

function signHs256(data: string, secret: string): string {
  const mac = createHmac('sha256', secret).update(data).digest()
  return base64UrlEncode(mac)
}

export function signJwtHs256(payload: JsonObject, secret: string): string {
  const header = { alg: 'HS256', typ: 'JWT' } as const

  const encodedHeader = base64UrlEncode(JSON.stringify(header))
  const encodedPayload = base64UrlEncode(JSON.stringify(payload))
  const signingInput = `${encodedHeader}.${encodedPayload}`
  const signature = signHs256(signingInput, secret)

  return `${signingInput}.${signature}`
}

export function verifyJwtHs256(
  token: string,
  secret: string,
): JsonObject | null {
  const parts = token.split('.')
  if (parts.length !== 3) return null

  const [encodedHeader, encodedPayload, encodedSignature] = parts
  if (!encodedHeader || !encodedPayload || !encodedSignature) return null

  let header: unknown
  try {
    header = JSON.parse(base64UrlDecode(encodedHeader).toString('utf-8'))
  } catch {
    return null
  }

  if (!header || typeof header !== 'object') return null
  const alg = (header as Record<string, unknown>).alg
  if (alg !== 'HS256') return null

  const expectedSignature = signHs256(
    `${encodedHeader}.${encodedPayload}`,
    secret,
  )
  const expected = Buffer.from(expectedSignature)
  const received = Buffer.from(encodedSignature)
  if (expected.length !== received.length) return null
  if (!timingSafeEqual(expected, received)) return null

  let payload: unknown
  try {
    payload = JSON.parse(base64UrlDecode(encodedPayload).toString('utf-8'))
  } catch {
    return null
  }
  if (!payload || typeof payload !== 'object') return null

  const exp = (payload as Record<string, unknown>).exp
  if (typeof exp === 'number') {
    const nowSec = Math.floor(Date.now() / 1000)
    if (nowSec >= exp) return null
  }

  return payload as JsonObject
}
