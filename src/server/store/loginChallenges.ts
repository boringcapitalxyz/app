import { randomBytes, randomUUID } from 'node:crypto'

import type { AuthChainType } from '@/server/utils/session'
import { getAppDb } from '@/server/db/appDb'

export type LoginChallenge = {
  id: string
  userChainType: AuthChainType
  userAddress: string
  payload: string
  payloadBytes: Uint8Array
  nonce: Uint8Array
  recipient: string
  createdAtMs: number
  expiresAtMs: number
}

const CHALLENGE_TTL_MS = 5 * 60 * 1000

function toIso(d: Date): string {
  return d.toISOString()
}

function parseDateMs(value: string): number {
  const ms = Date.parse(value)
  if (!Number.isFinite(ms)) {
    throw new Error(`Invalid date: ${value}`)
  }
  return ms
}

export async function createLoginChallenge(args: {
  userChainType: AuthChainType
  userAddress: string
  payload: string
  recipient: string
  id?: string
  nonce?: Uint8Array
}): Promise<LoginChallenge> {
  const nowMs = Date.now()
  const id = args.id ?? randomUUID()
  const nonce = args.nonce ?? randomBytes(32)

  const expiresAtMs = nowMs + CHALLENGE_TTL_MS
  const payloadBytes = new TextEncoder().encode(args.payload)

  const db = getAppDb()
  const nowIso = toIso(new Date(nowMs))

  // Best-effort cleanup for prior challenges (avoid unbounded growth).
  await db
    .deleteFrom('login_challenges')
    .where('expires_at', '<', nowIso)
    .execute()

  await db
    .insertInto('login_challenges')
    .values({
      id,
      user_chain_type: args.userChainType,
      user_address: args.userAddress,
      payload: args.payload,
      nonce: Buffer.from(nonce),
      recipient: args.recipient,
      expires_at: toIso(new Date(expiresAtMs)),
    })
    .execute()

  return {
    id,
    userChainType: args.userChainType,
    userAddress: args.userAddress,
    payload: args.payload,
    payloadBytes,
    nonce,
    recipient: args.recipient,
    createdAtMs: nowMs,
    expiresAtMs,
  }
}

export async function consumeLoginChallenge(
  id: string,
): Promise<LoginChallenge | null> {
  const db = getAppDb()
  const nowIso = toIso(new Date())

  const row = await db
    .deleteFrom('login_challenges')
    .where('id', '=', id)
    .where('expires_at', '>', nowIso)
    .returningAll()
    .executeTakeFirst()

  if (!row) return null

  const userChainType = row.user_chain_type as AuthChainType
  const userAddress = row.user_address
  const payloadBytes = new TextEncoder().encode(row.payload)
  const nonce = Uint8Array.from(row.nonce)

  return {
    id: row.id,
    userChainType,
    userAddress,
    payload: row.payload,
    payloadBytes,
    nonce,
    recipient: row.recipient,
    createdAtMs: parseDateMs(row.created_at),
    expiresAtMs: parseDateMs(row.expires_at),
  }
}
