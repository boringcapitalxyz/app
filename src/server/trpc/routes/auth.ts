import {
  createHash,
  createPublicKey,
  randomBytes,
  randomUUID,
  timingSafeEqual,
  verify,
} from 'node:crypto'

import { authIdentity } from '@defuse-protocol/internal-utils'
import { base58 } from '@scure/base'
import { TRPCError } from '@trpc/server'
import { verifyMessage } from 'viem'
import { z } from 'zod'

import { publicProcedure } from '../init'

import type { TRPCRouterRecord } from '@trpc/server'
import type { AppSession, AuthChainType } from '@/server/utils/session'

import {
  consumeLoginChallenge,
  createLoginChallenge,
} from '@/server/store/loginChallenges'
import { nearAccountHasAccessKey } from '@/server/services/nearAccessKeys'
import { verifyNep413SignedMessage } from '@/server/utils/nep413'
import { clearSessionCookie, setSessionCookie } from '@/server/utils/session'

const AuthChainTypeSchema = z.enum(['evm', 'solana', 'near', 'webauthn'])

const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')

function normalizeAuthAddress(
  chainType: AuthChainType,
  address: string,
): string {
  const trimmed = address.trim()
  if (chainType === 'evm' || chainType === 'near') return trimmed.toLowerCase()
  return trimmed
}

function getRequestOrigin(request: Request): string {
  const url = new URL(request.url)

  const forwardedProto = request.headers
    .get('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim()
  const forwardedHost = request.headers
    .get('x-forwarded-host')
    ?.split(',')[0]
    ?.trim()

  const proto = forwardedProto?.length
    ? forwardedProto
    : url.protocol.slice(0, -1)
  const host = forwardedHost?.length
    ? forwardedHost
    : (request.headers.get('host') ?? url.host)
  return `${proto}://${host}`
}

function getRequestHostname(request: Request): string {
  try {
    return new URL(getRequestOrigin(request)).hostname
  } catch {
    return new URL(request.url).hostname
  }
}

function getRelyingPartyId(hostname: string): string {
  const value = hostname.trim()
  if (!value) return 'localhost'

  const isIpv4 =
    /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(value) &&
    value.split('.').every((p) => {
      const n = Number(p)
      return Number.isInteger(n) && n >= 0 && n <= 255
    })
  if (isIpv4 || value === 'localhost') return value

  const parts = value.split('.')
  if (parts.length < 2) return value
  return parts.slice(-2).join('.')
}

function base64UrlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/')
  const padLength = (4 - (normalized.length % 4)) % 4
  return Buffer.from(`${normalized}${'='.repeat(padLength)}`, 'base64')
}

function base64UrlEncode(bytes: Uint8Array): string {
  return Buffer.from(bytes)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
}

function sha256(bytes: Uint8Array): Buffer {
  return createHash('sha256').update(Buffer.from(bytes)).digest()
}

function ed25519PublicKeyObject(rawKey: Uint8Array) {
  const spki = Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(rawKey)])
  return createPublicKey({ key: spki, format: 'der', type: 'spki' })
}

function verifyEd25519(args: {
  publicKeyRaw: Uint8Array
  message: Uint8Array
  signature: Uint8Array
}): boolean {
  if (args.publicKeyRaw.length !== 32) return false
  const key = ed25519PublicKeyObject(args.publicKeyRaw)
  return verify(
    null,
    Buffer.from(args.message),
    key,
    Buffer.from(args.signature),
  )
}

function parseWebAuthnPublicKey(publicKey: string): {
  alg: 'p256' | 'ed25519'
  raw: Uint8Array
} {
  const trimmed = publicKey.trim()
  const parts = trimmed.split(':')
  if (parts.length !== 2) {
    throw new Error('Invalid passkey public key format')
  }
  const [prefix, encoded] = parts
  if (prefix !== 'p256' && prefix !== 'ed25519') {
    throw new Error('Unsupported passkey public key prefix')
  }

  const raw = base58.decode(encoded)
  if (prefix === 'p256' && raw.length !== 64) {
    throw new Error('Invalid p256 public key length')
  }
  if (prefix === 'ed25519' && raw.length !== 32) {
    throw new Error('Invalid ed25519 public key length')
  }

  return { alg: prefix, raw }
}

function webAuthnPublicKeyObject(publicKey: string) {
  const parsed = parseWebAuthnPublicKey(publicKey)
  if (parsed.alg === 'ed25519') {
    return { alg: 'ed25519' as const, key: ed25519PublicKeyObject(parsed.raw) }
  }

  const x = parsed.raw.slice(0, 32)
  const y = parsed.raw.slice(32, 64)
  const jwk = {
    kty: 'EC',
    crv: 'P-256',
    x: base64UrlEncode(x),
    y: base64UrlEncode(y),
  } as const

  return {
    alg: 'p256' as const,
    key: createPublicKey({ key: jwk, format: 'jwk' }),
  }
}

function verifyWebAuthnAssertion(args: {
  publicKey: string
  expectedChallenge: Uint8Array
  expectedOrigin: string
  rpId: string
  signature: {
    signature: string
    clientDataJSON: string
    authenticatorData: string
  }
}): boolean {
  const signatureBytes = Buffer.from(args.signature.signature, 'base64')
  const clientDataJSON = Buffer.from(args.signature.clientDataJSON, 'base64')
  const authenticatorData = Buffer.from(
    args.signature.authenticatorData,
    'base64',
  )

  let clientData: unknown
  try {
    clientData = JSON.parse(clientDataJSON.toString('utf-8'))
  } catch {
    return false
  }

  if (!clientData || typeof clientData !== 'object') return false

  const type = (clientData as Record<string, unknown>).type
  if (type !== 'webauthn.get') return false

  const challenge = (clientData as Record<string, unknown>).challenge
  if (typeof challenge !== 'string') return false

  const challengeBytes = base64UrlDecode(challenge)
  const expectedChallenge = Buffer.from(args.expectedChallenge)
  if (challengeBytes.length !== expectedChallenge.length) return false
  if (!timingSafeEqual(challengeBytes, expectedChallenge)) return false

  const origin = (clientData as Record<string, unknown>).origin
  if (typeof origin !== 'string') return false
  if (origin !== args.expectedOrigin) return false

  if (authenticatorData.length < 32) return false
  const rpIdHash = authenticatorData.subarray(0, 32)
  const expectedRpIdHash = sha256(new TextEncoder().encode(args.rpId))
  if (!timingSafeEqual(rpIdHash, expectedRpIdHash)) return false

  const clientDataHash = sha256(clientDataJSON)
  const signedBytes = Buffer.concat([authenticatorData, clientDataHash])

  let key: ReturnType<typeof webAuthnPublicKeyObject>
  try {
    key = webAuthnPublicKeyObject(args.publicKey)
  } catch {
    return false
  }
  if (key.alg === 'ed25519') {
    return verify(null, signedBytes, key.key, signatureBytes)
  }

  return verify('sha256', signedBytes, key.key, signatureBytes)
}

const ChallengeInputSchema = z.object({
  userAddress: z.string().min(1),
  userChainType: AuthChainTypeSchema,
})

const LoginInputSchema = z.object({
  challengeId: z.string().min(1),
  user: z.object({
    userAddress: z.string().min(1),
    userChainType: AuthChainTypeSchema,
  }),
  signedMessage: z.discriminatedUnion('messageType', [
    z.object({
      messageType: z.literal('ERC191'),
      message: z.string().min(1),
      signature: z.string().min(1),
    }),
    z.object({
      messageType: z.literal('SOLANA'),
      message: z.string().min(1),
      signature: z.string().min(1),
    }),
    z.object({
      messageType: z.literal('NEP413'),
      message: z.string().min(1),
      recipient: z.string().min(1),
      nonce: z.string().min(1),
      callbackUrl: z.string().min(1).optional(),
      publicKey: z.string().min(1),
      signature: z.string().min(1),
    }),
    z.object({
      messageType: z.literal('WEBAUTHN'),
      payload: z.string().min(1),
      signature: z.object({
        signature: z.string().min(1),
        clientDataJSON: z.string().min(1),
        authenticatorData: z.string().min(1),
      }),
    }),
  ]),
})

export const authRouter = {
  me: publicProcedure.query(({ ctx }) => {
    return { session: ctx.session }
  }),

  logout: publicProcedure.mutation(({ ctx }) => {
    clearSessionCookie({ resHeaders: ctx.resHeaders, request: ctx.request })
    return { ok: true }
  }),

  challenge: publicProcedure
    .input(ChallengeInputSchema)
    .mutation(({ ctx, input }) => {
      const origin = getRequestOrigin(ctx.request)
      const hostname = getRequestHostname(ctx.request)

      const userChainType = input.userChainType
      const userAddress = normalizeAuthAddress(userChainType, input.userAddress)

      const id = randomUUID()
      const nonce = randomBytes(32)

      const issuedAt = new Date()
      const payload = JSON.stringify(
        {
          type: 'basket_login',
          version: 1,
          challengeId: id,
          origin,
          nonce: Buffer.from(nonce).toString('base64'),
          issuedAt: issuedAt.toISOString(),
        },
        null,
        2,
      )

      const record = createLoginChallenge({
        id,
        nonce,
        userChainType,
        userAddress,
        payload,
        recipient: hostname,
        callbackUrl: origin,
      })

      const payloadBytes = record.payloadBytes

      const signingRequest =
        userChainType === 'evm'
          ? {
              messageType: 'ERC191' as const,
              message: record.payload,
            }
          : userChainType === 'solana'
            ? {
                messageType: 'SOLANA' as const,
                message: Buffer.from(payloadBytes).toString('base64'),
              }
            : userChainType === 'near'
              ? {
                  messageType: 'NEP413' as const,
                  message: record.payload,
                  recipient: record.recipient,
                  nonce: Buffer.from(record.nonce).toString('base64'),
                }
              : (() => {
                  const challenge = sha256(payloadBytes)
                  return {
                    messageType: 'WEBAUTHN' as const,
                    challenge: Buffer.from(challenge).toString('base64'),
                    payload: record.payload,
                  }
                })()

      return {
        challengeId: record.id,
        expiresAt: new Date(record.expiresAtMs).toISOString(),
        user: { userAddress, userChainType },
        signingRequest,
      }
    }),

  login: publicProcedure
    .input(LoginInputSchema)
    .mutation(async ({ ctx, input }) => {
      const record = consumeLoginChallenge(input.challengeId)
      if (!record) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Login challenge expired. Request a new one.',
        })
      }

      const userChainType = input.user.userChainType
      const userAddress = normalizeAuthAddress(
        userChainType,
        input.user.userAddress,
      )

      if (
        record.userChainType !== userChainType ||
        normalizeAuthAddress(record.userChainType, record.userAddress) !==
          userAddress
      ) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Login challenge does not match the connected wallet.',
        })
      }

      const payloadBytes = record.payloadBytes

      let ok = false
      switch (input.signedMessage.messageType) {
        case 'ERC191': {
          if (userChainType !== 'evm') break
          if (input.signedMessage.message !== record.payload) break
          try {
            ok = verifyMessage({
              address: userAddress as `0x${string}`,
              message: record.payload,
              signature: input.signedMessage.signature as `0x${string}`,
            })
          } catch {
            ok = false
          }
          break
        }

        case 'SOLANA': {
          if (userChainType !== 'solana') break
          const messageBytes = Buffer.from(
            input.signedMessage.message,
            'base64',
          )
          if (messageBytes.length !== payloadBytes.length) break
          if (!timingSafeEqual(messageBytes, Buffer.from(payloadBytes))) break
          const sigBytes = Buffer.from(input.signedMessage.signature, 'base64')
          try {
            const publicKeyRaw = base58.decode(userAddress)
            ok = verifyEd25519({
              publicKeyRaw,
              message: payloadBytes,
              signature: sigBytes,
            })
          } catch {
            ok = false
          }
          break
        }

        case 'NEP413': {
          if (userChainType !== 'near') break
          if (input.signedMessage.message !== record.payload) break
          if (input.signedMessage.recipient !== record.recipient) break
          if (
            input.signedMessage.callbackUrl &&
            input.signedMessage.callbackUrl !== record.callbackUrl
          ) {
            break
          }
          const nonceBytes = Buffer.from(input.signedMessage.nonce, 'base64')
          if (nonceBytes.length !== record.nonce.length) break
          if (!timingSafeEqual(nonceBytes, Buffer.from(record.nonce))) break

          try {
            ok =
              verifyNep413SignedMessage({
                message: input.signedMessage.message,
                recipient: input.signedMessage.recipient,
                nonce: nonceBytes,
                publicKey: input.signedMessage.publicKey,
                signature: input.signedMessage.signature,
              }) ||
              verifyNep413SignedMessage({
                message: input.signedMessage.message,
                recipient: input.signedMessage.recipient,
                callbackUrl: record.callbackUrl,
                nonce: nonceBytes,
                publicKey: input.signedMessage.publicKey,
                signature: input.signedMessage.signature,
              })
          } catch {
            ok = false
          }
          if (!ok) break

          try {
            ok = await nearAccountHasAccessKey({
              accountId: userAddress,
              publicKey: input.signedMessage.publicKey,
            })
          } catch (err) {
            throw new TRPCError({
              code: 'INTERNAL_SERVER_ERROR',
              message: 'Unable to verify NEAR account access key',
              cause: err,
            })
          }
          break
        }

        case 'WEBAUTHN': {
          if (userChainType !== 'webauthn') break
          if (input.signedMessage.payload !== record.payload) break
          const origin = getRequestOrigin(ctx.request)
          const hostname = getRequestHostname(ctx.request)
          const rpId = getRelyingPartyId(hostname)

          const expectedChallenge = sha256(payloadBytes)
          try {
            ok = verifyWebAuthnAssertion({
              publicKey: userAddress,
              expectedChallenge,
              expectedOrigin: origin,
              rpId,
              signature: input.signedMessage.signature,
            })
          } catch {
            ok = false
          }
          break
        }
      }

      if (!ok) {
        throw new TRPCError({
          code: 'UNAUTHORIZED',
          message: 'Invalid signature',
        })
      }

      const intentsUserId = authIdentity.authHandleToIntentsUserId(
        record.userAddress,
        record.userChainType,
      )

      const session: AppSession = {
        intentsUserId,
        chainType: record.userChainType,
        address: record.userAddress,
      }

      setSessionCookie({
        resHeaders: ctx.resHeaders,
        request: ctx.request,
        session,
      })
      return { session }
    }),
} satisfies TRPCRouterRecord
