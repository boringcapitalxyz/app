import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { intentsRouter } from './intents'

import { resetServerEnvForTests } from '@/server/env'
import { createTRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'

const { publishIntentsMock } = vi.hoisted(() => ({
  publishIntentsMock: vi.fn(),
}))

vi.mock('@defuse-protocol/internal-utils', () => ({
  messageFactory: {
    makeChallenge: vi.fn((payload: Uint8Array) => payload),
  },
  prepareBroadcastRequest: {
    prepareSwapSignedData: vi.fn((_signedData: unknown) => _signedData),
  },
  solverRelay: {
    publishIntents: publishIntentsMock,
  },
}))

function makeOkResult(intentHashes: Array<string>) {
  return {
    isErr: () => false,
    unwrap: () => intentHashes,
    unwrapErr: () => {
      throw new Error('Unexpected unwrapErr call for ok result')
    },
  }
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

beforeEach(() => {
  vi.stubEnv('SOLVER_RELAY_BASE_URL', '')
  vi.stubEnv('SOLVER_RELAY_API_KEY', '')
  vi.stubEnv('ONECLICK_API_KEY', '')
  resetServerEnvForTests()
  publishIntentsMock.mockReset()
  publishIntentsMock.mockResolvedValue(makeOkResult(['intent_hash_1']))
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  resetServerEnvForTests()
})

describe('intentsRouter.publishIntents', () => {
  it('uses the legacy default relay URL and does not fall back to ONECLICK_API_KEY', async () => {
    vi.stubEnv('ONECLICK_API_KEY', 'oneclick-only-key')
    resetServerEnvForTests()

    const trpc = createTRPCRouter({ intents: intentsRouter })
    const caller = trpc.createCaller(makeTestContext())

    const result = await caller.intents.publishIntents({
      signedDatas: [{ any: 'payload' }],
    })

    expect(result).toEqual({ intentHashes: ['intent_hash_1'] })
    expect(publishIntentsMock).toHaveBeenCalledWith(
      {
        quote_hashes: [],
        signed_datas: [{ any: 'payload' }],
      },
      {
        baseURL: 'https://solver-relay-v2.chaindefuser.com/',
        solverRelayApiKey: undefined,
      },
    )
  })

  it('respects explicit solver relay env overrides', async () => {
    vi.stubEnv('SOLVER_RELAY_BASE_URL', 'https://relay.example.test/api')
    vi.stubEnv('SOLVER_RELAY_API_KEY', 'relay-key')
    vi.stubEnv('ONECLICK_API_KEY', 'oneclick-only-key')
    resetServerEnvForTests()

    const trpc = createTRPCRouter({ intents: intentsRouter })
    const caller = trpc.createCaller(makeTestContext())

    await caller.intents.publishIntents({
      signedDatas: [{ any: 'payload' }],
      quoteHashes: ['quote_hash_1'],
    })

    expect(publishIntentsMock).toHaveBeenCalledWith(
      {
        quote_hashes: ['quote_hash_1'],
        signed_datas: [{ any: 'payload' }],
      },
      {
        baseURL: 'https://relay.example.test/api/',
        solverRelayApiKey: 'relay-key',
      },
    )
  })
})
