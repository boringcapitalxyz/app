import { generateKeyPairSync, sign } from 'node:crypto'

import { base58 } from '@scure/base'
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../../scripts/db/testDb'
import { runMigrations } from '../../../../scripts/db/runMigrations'

import { authRouter } from './auth'
import type { TRPCError } from '@trpc/server'

import { createLoginChallenge } from '@/server/store/loginChallenges'
import { createTRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'
import { computeNep413SigningHash } from '@/server/utils/nep413'

function makeNearPublicKey(publicKey: CryptoKey | unknown): string {
  const key = publicKey as { export: (args: unknown) => ArrayBuffer | Buffer }
  const spki = Buffer.from(
    key.export({ format: 'der', type: 'spki' }) as Buffer,
  )
  const raw = spki.subarray(spki.length - 32)
  return `ed25519:${base58.encode(Uint8Array.from(raw))}`
}

function makeTestContext() {
  const request = new Request('http://localhost/trpc', {
    headers: {
      host: 'example.com',
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'example.com',
    },
  })
  return createTRPCContext({ request, resHeaders: new Headers() })
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('authRouter.login (NEP-413)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({ prefix: 'bucket_vitest_auth' })
    process.env.APP_DATABASE_URL = db.databaseUrl

    const { resetServerEnvForTests } = await import('@/server/env')
    resetServerEnvForTests()

    await runMigrations({
      databaseUrl: db.databaseUrl,
      migrationTableSchema: db.kind === 'schema' ? db.dbName : undefined,
    })
  })

  afterAll(async () => {
    const { destroyAppDbForTests } = await import('@/server/db/appDb')
    await destroyAppDbForTests()
    await dropDatabase(db)
  })

  it('rejects valid signatures for public keys not on the claimed account', async () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519')
    const nearPublicKey = makeNearPublicKey(publicKey)

    const record = await createLoginChallenge({
      id: '00000000-0000-0000-0000-000000000011',
      nonce: Buffer.alloc(32, 7),
      userChainType: 'near',
      userAddress: 'victim.near',
      payload: 'test payload',
      recipient: 'example.com',
    })

    const digest = computeNep413SigningHash({
      message: record.payload,
      recipient: record.recipient,
      nonce: record.nonce,
    })
    const signature = sign(null, Buffer.from(digest), privateKey).toString(
      'base64',
    )

    const fetchMock = vi.fn((_input: RequestInfo | URL, init) => {
      const body = JSON.parse(String(init?.body)) as {
        id: string
        method: string
        params?: Record<string, unknown>
      }
      expect(body.method).toBe('query')
      expect(body.params?.request_type).toBe('view_access_key')

      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            error: `access key ${nearPublicKey} does not exist while viewing`,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    })
    vi.stubGlobal('fetch', fetchMock as unknown as typeof fetch)

    const trpc = createTRPCRouter({ auth: authRouter })
    const caller = trpc.createCaller(makeTestContext())

    await expect(
      caller.auth.login({
        challengeId: record.id,
        user: { userChainType: 'near', userAddress: record.userAddress },
        signedMessage: {
          messageType: 'NEP413',
          message: record.payload,
          recipient: record.recipient,
          nonce: Buffer.from(record.nonce).toString('base64'),
          publicKey: nearPublicKey,
          signature,
        },
      }),
    ).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      message: 'Invalid signature',
    } satisfies Partial<TRPCError>)
  })

  it('accepts NEP-413 logins when the key is an access key for the account', async () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519')
    const nearPublicKey = makeNearPublicKey(publicKey)

    const record = await createLoginChallenge({
      id: '00000000-0000-0000-0000-000000000012',
      nonce: Buffer.alloc(32, 9),
      userChainType: 'near',
      userAddress: 'user.near',
      payload: 'test payload',
      recipient: 'example.com',
    })

    const digest = computeNep413SigningHash({
      message: record.payload,
      recipient: record.recipient,
      nonce: record.nonce,
    })
    const signature = sign(null, Buffer.from(digest), privateKey).toString(
      'base64',
    )

    const fetchMock = vi.fn((_input: RequestInfo | URL, init) => {
      const body = JSON.parse(String(init?.body)) as { id: string }
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: { permission: 'FullAccess' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    })
    vi.stubGlobal('fetch', fetchMock as unknown as typeof fetch)

    const trpc = createTRPCRouter({ auth: authRouter })
    const caller = trpc.createCaller(makeTestContext())

    const res = await caller.auth.login({
      challengeId: record.id,
      user: { userChainType: 'near', userAddress: record.userAddress },
      signedMessage: {
        messageType: 'NEP413',
        message: record.payload,
        recipient: record.recipient,
        nonce: Buffer.from(record.nonce).toString('base64'),
        publicKey: nearPublicKey,
        signature,
      },
    })

    expect(res.session).toMatchObject({
      chainType: 'near',
      address: record.userAddress,
    })
    expect(fetchMock).toHaveBeenCalled()
  })

  it('rejects signatures that include callbackUrl in the NEP-413 digest', async () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519')
    const nearPublicKey = makeNearPublicKey(publicKey)

    const record = await createLoginChallenge({
      id: '00000000-0000-0000-0000-000000000013',
      nonce: Buffer.alloc(32, 5),
      userChainType: 'near',
      userAddress: 'user.near',
      payload: 'test payload',
      recipient: 'example.com',
    })

    const digest = computeNep413SigningHash({
      message: record.payload,
      recipient: record.recipient,
      nonce: record.nonce,
      callbackUrl: 'https://example.com',
    })
    const signature = sign(null, Buffer.from(digest), privateKey).toString(
      'base64',
    )

    const fetchMock = vi.fn(() => {
      throw new Error('fetch should not be called')
    })
    vi.stubGlobal('fetch', fetchMock as unknown as typeof fetch)

    const trpc = createTRPCRouter({ auth: authRouter })
    const caller = trpc.createCaller(makeTestContext())

    await expect(
      caller.auth.login({
        challengeId: record.id,
        user: { userChainType: 'near', userAddress: record.userAddress },
        signedMessage: {
          messageType: 'NEP413',
          message: record.payload,
          recipient: record.recipient,
          nonce: Buffer.from(record.nonce).toString('base64'),
          publicKey: nearPublicKey,
          signature,
        },
      }),
    ).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      message: 'Invalid signature',
    } satisfies Partial<TRPCError>)
  })
})
