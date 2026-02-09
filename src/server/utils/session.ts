import { randomUUID } from 'node:crypto'

import { getServerEnv } from '@/server/env'
import { parseCookieHeader, serializeCookie } from '@/server/utils/cookies'
import { signJwtHs256, verifyJwtHs256 } from '@/server/utils/jwt'

export type AuthChainType = 'evm' | 'solana' | 'near' | 'webauthn'

export type AppSession = {
  intentsUserId: string
  chainType: AuthChainType
  address: string
}

const SESSION_COOKIE_NAME = 'boringcompany_session'
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7

let cachedJwtSecret: string | null = null

function getJwtSecret(): string {
  if (cachedJwtSecret) return cachedJwtSecret

  const env = getServerEnv()
  if (env.APP_JWT_SECRET) {
    cachedJwtSecret = env.APP_JWT_SECRET
    return cachedJwtSecret
  }

  cachedJwtSecret = `${randomUUID()}${randomUUID()}`
  console.warn(
    'APP_JWT_SECRET is not set; using an ephemeral JWT secret (sessions reset on server restart).',
  )
  return cachedJwtSecret
}

function isSecureRequest(request: Request): boolean {
  const forwardedProto = request.headers.get('x-forwarded-proto')
  if (forwardedProto) {
    const proto = forwardedProto.split(',')[0]?.trim().toLowerCase()
    return proto === 'https'
  }

  try {
    return new URL(request.url).protocol === 'https:'
  } catch {
    return false
  }
}

function normalizeSessionPayload(raw: unknown): AppSession | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>

  const intentsUserId = typeof obj.sub === 'string' ? obj.sub.trim() : ''
  const chainType = typeof obj.chainType === 'string' ? obj.chainType : ''
  const address = typeof obj.address === 'string' ? obj.address.trim() : ''
  if (!intentsUserId || !address) return null

  if (
    chainType !== 'evm' &&
    chainType !== 'solana' &&
    chainType !== 'near' &&
    chainType !== 'webauthn'
  ) {
    return null
  }

  return { intentsUserId, chainType, address }
}

export function getSessionFromRequest(request: Request): AppSession | null {
  const cookies = parseCookieHeader(request.headers.get('cookie'))
  const token = cookies[SESSION_COOKIE_NAME]
  if (!token) return null

  const payload = verifyJwtHs256(token, getJwtSecret())
  return normalizeSessionPayload(payload)
}

export function setSessionCookie(args: {
  resHeaders: Headers
  request: Request
  session: AppSession
}): void {
  const nowSec = Math.floor(Date.now() / 1000)

  const token = signJwtHs256(
    {
      sub: args.session.intentsUserId,
      chainType: args.session.chainType,
      address: args.session.address,
      iat: nowSec,
      exp: nowSec + SESSION_MAX_AGE_SECONDS,
      jti: randomUUID(),
    },
    getJwtSecret(),
  )

  args.resHeaders.append(
    'Set-Cookie',
    serializeCookie(SESSION_COOKIE_NAME, token, {
      path: '/',
      httpOnly: true,
      secure: isSecureRequest(args.request),
      sameSite: 'Lax',
      maxAge: SESSION_MAX_AGE_SECONDS,
    }),
  )
}

export function clearSessionCookie(args: {
  resHeaders: Headers
  request: Request
}): void {
  args.resHeaders.append(
    'Set-Cookie',
    serializeCookie(SESSION_COOKIE_NAME, '', {
      path: '/',
      httpOnly: true,
      secure: isSecureRequest(args.request),
      sameSite: 'Lax',
      maxAge: 0,
      expires: new Date(0),
    }),
  )
}
