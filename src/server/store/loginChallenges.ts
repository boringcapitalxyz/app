import { randomBytes, randomUUID } from 'node:crypto'

import type { AuthChainType } from '@/server/utils/session'

export type LoginChallenge = {
  id: string
  userChainType: AuthChainType
  userAddress: string
  payload: string
  payloadBytes: Uint8Array
  nonce: Uint8Array
  recipient: string
  callbackUrl: string
  createdAtMs: number
  expiresAtMs: number
}

const CHALLENGE_TTL_MS = 5 * 60 * 1000

const challengesById = new Map<string, LoginChallenge>()

function pruneExpired(nowMs: number) {
  for (const [id, challenge] of challengesById.entries()) {
    if (challenge.expiresAtMs <= nowMs) {
      challengesById.delete(id)
    }
  }
}

export function createLoginChallenge(args: {
  userChainType: AuthChainType
  userAddress: string
  payload: string
  recipient: string
  callbackUrl: string
  id?: string
  nonce?: Uint8Array
}): LoginChallenge {
  const nowMs = Date.now()
  pruneExpired(nowMs)

  const id = args.id ?? randomUUID()
  const payloadBytes = new TextEncoder().encode(args.payload)
  const nonce = args.nonce ?? randomBytes(32)

  const challenge: LoginChallenge = {
    id,
    userChainType: args.userChainType,
    userAddress: args.userAddress,
    payload: args.payload,
    payloadBytes,
    nonce,
    recipient: args.recipient,
    callbackUrl: args.callbackUrl,
    createdAtMs: nowMs,
    expiresAtMs: nowMs + CHALLENGE_TTL_MS,
  }

  challengesById.set(id, challenge)
  return challenge
}

export function consumeLoginChallenge(id: string): LoginChallenge | null {
  const existing = challengesById.get(id)
  if (!existing) return null

  challengesById.delete(id)

  const nowMs = Date.now()
  if (existing.expiresAtMs <= nowMs) return null

  return existing
}
