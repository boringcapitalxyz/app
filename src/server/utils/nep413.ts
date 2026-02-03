import { createHash, createPublicKey, verify } from 'node:crypto'

import { base58 } from '@scure/base'

const NEP413_PREFIX_TAG = 2 ** 31 + 413
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')

function borshU32(value: number): Uint8Array {
  const buf = Buffer.alloc(4)
  buf.writeUInt32LE(value >>> 0, 0)
  return buf
}

function borshString(value: string): Uint8Array {
  const data = Buffer.from(value, 'utf-8')
  const len = Buffer.alloc(4)
  len.writeUInt32LE(data.length, 0)
  return Buffer.concat([len, data])
}

function borshOptionString(value: string | undefined): Uint8Array {
  if (!value) return Buffer.from([0])
  return Buffer.concat([Buffer.from([1]), borshString(value)])
}

function borshPayload(args: {
  message: string
  nonce: Uint8Array
  recipient: string
  callbackUrl?: string
}): Uint8Array {
  if (args.nonce.length !== 32) {
    throw new Error('NEP-413 nonce must be 32 bytes')
  }

  return Buffer.concat([
    borshString(args.message),
    Buffer.from(args.nonce),
    borshString(args.recipient),
    borshOptionString(args.callbackUrl),
  ])
}

export function computeNep413SigningHash(args: {
  message: string
  nonce: Uint8Array
  recipient: string
  callbackUrl?: string
}): Uint8Array {
  const prelude = borshU32(NEP413_PREFIX_TAG)
  const payload = borshPayload(args)
  const bytes = Buffer.concat([Buffer.from(prelude), Buffer.from(payload)])
  return createHash('sha256').update(bytes).digest()
}

function parseNearEd25519PublicKey(publicKey: string): Uint8Array {
  const trimmed = publicKey.trim()
  const parts = trimmed.split(':')
  if (parts.length !== 2 || parts[0] !== 'ed25519') {
    throw new Error('Expected ed25519 publicKey')
  }

  const raw = base58.decode(parts[1])
  if (raw.length !== 32) {
    throw new Error('Invalid ed25519 public key length')
  }
  return raw
}

function ed25519PublicKeyObject(rawKey: Uint8Array) {
  const spki = Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(rawKey)])
  return createPublicKey({ key: spki, format: 'der', type: 'spki' })
}

export function verifyNep413SignedMessage(args: {
  message: string
  nonce: Uint8Array
  recipient: string
  callbackUrl?: string
  publicKey: string
  signature: string
}): boolean {
  const rawKey = parseNearEd25519PublicKey(args.publicKey)
  const publicKey = ed25519PublicKeyObject(rawKey)

  const digest = computeNep413SigningHash({
    message: args.message,
    nonce: args.nonce,
    recipient: args.recipient,
    callbackUrl: args.callbackUrl,
  })

  const signatureBytes = Buffer.from(args.signature, 'base64')
  return verify(null, Buffer.from(digest), publicKey, signatureBytes)
}
