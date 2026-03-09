import { afterEach, describe, expect, it, vi } from 'vitest'

import { walletRouter } from './wallet'

import { createAppError } from '@/server/lib/errors/appError'
import { createTRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'

const {
  getNearBalanceYoctoMock,
  getNep141BalanceMock,
  getNep245BalanceMock,
  getIntentsBalancesMock,
  getIntentsOwnedTokenIdsMock,
  getIntentsTokenMetaByIdsMock,
} = vi.hoisted(() => ({
  getNearBalanceYoctoMock: vi.fn(),
  getNep141BalanceMock: vi.fn(),
  getNep245BalanceMock: vi.fn(),
  getIntentsBalancesMock: vi.fn(),
  getIntentsOwnedTokenIdsMock: vi.fn(),
  getIntentsTokenMetaByIdsMock: vi.fn(),
}))

vi.mock('@/server/services/wallet', () => ({
  NEP141_PREFIX: 'nep141:',
  NEP245_PREFIX: 'nep245:',
  getIntentsBalances: getIntentsBalancesMock,
  getIntentsOwnedTokenIds: getIntentsOwnedTokenIdsMock,
  getNearBalanceYocto: getNearBalanceYoctoMock,
  getNep141Balance: getNep141BalanceMock,
  getNep245Balance: getNep245BalanceMock,
  parseNep245AssetId: (assetId: string) => {
    const [, contractId = '', tokenId = ''] = assetId.split(':')
    return [contractId, tokenId]
  },
}))

vi.mock('@/server/services/intentsTokenMeta', () => ({
  getIntentsTokenMetaByIds: getIntentsTokenMetaByIdsMock,
}))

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

function makeCaller() {
  const trpc = createTRPCRouter({ wallet: walletRouter })
  return trpc.createCaller(makeTestContext())
}

afterEach(() => {
  vi.restoreAllMocks()
  getNearBalanceYoctoMock.mockReset()
  getNep141BalanceMock.mockReset()
  getNep245BalanceMock.mockReset()
  getIntentsBalancesMock.mockReset()
  getIntentsOwnedTokenIdsMock.mockReset()
  getIntentsTokenMetaByIdsMock.mockReset()
})

describe('walletRouter', () => {
  it('returns structured per-asset balance errors with request ids', async () => {
    getNearBalanceYoctoMock.mockResolvedValue('100')
    getNep141BalanceMock.mockRejectedValue(new Error('boom'))

    const caller = makeCaller()
    const result = await caller.wallet.getBalances({
      accountId: 'alice.near',
      assetIds: ['near', 'nep141:usdc.near', 'unsupported'],
    })

    expect(result.balances).toMatchObject({
      near: '100',
      'nep141:usdc.near': '0',
      unsupported: '0',
    })
    expect(result.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          assetId: 'nep141:usdc.near',
          error: expect.objectContaining({
            machine: expect.objectContaining({
              domain: 'WALLET',
              reason: 'BALANCE_QUERY_FAILED',
            }),
            debug: expect.objectContaining({
              requestId: expect.any(String),
              entityId: 'nep141:usdc.near',
            }),
          }),
        }),
        expect.objectContaining({
          assetId: 'unsupported',
          error: expect.objectContaining({
            machine: expect.objectContaining({
              domain: 'WALLET',
              reason: 'ASSET_ID_INVALID',
            }),
            debug: expect.objectContaining({
              requestId: expect.any(String),
              entityId: 'unsupported',
            }),
          }),
        }),
      ]),
    )
  })

  it('returns structured token balance errors for single-token lookups', async () => {
    getIntentsBalancesMock.mockResolvedValue({
      balances: {
        'token-1': '0',
      },
      errors: [
        {
          tokenId: 'token-1',
          error: createAppError({
            domain: 'WALLET',
            reason: 'BALANCE_QUERY_FAILED',
          }),
        },
      ],
    })

    const caller = makeCaller()
    const result = await caller.wallet.getIntentsTokenBalance({
      intentsAccountId: 'alice.near',
      tokenId: 'token-1',
    })

    expect(result.balance).toBe('0')
    expect(result.error).toMatchObject({
      machine: {
        domain: 'WALLET',
        reason: 'BALANCE_QUERY_FAILED',
      },
      debug: {
        requestId: expect.any(String),
        entityId: 'token-1',
      },
    })
  })

  it('returns structured token balance errors for multi-token lookups', async () => {
    getIntentsBalancesMock.mockResolvedValue({
      balances: {
        'token-1': '0',
        'token-2': '42',
      },
      errors: [
        {
          tokenId: 'token-1',
          error: createAppError({
            domain: 'WALLET',
            reason: 'BALANCE_UNAVAILABLE',
          }),
        },
      ],
    })

    const caller = makeCaller()
    const result = await caller.wallet.getIntentsTokenBalances({
      intentsAccountId: 'alice.near',
      tokenIds: ['token-1', 'token-2'],
    })

    expect(result.balances).toEqual({
      'token-1': '0',
      'token-2': '42',
    })
    expect(result.errors).toEqual([
      expect.objectContaining({
        tokenId: 'token-1',
        error: expect.objectContaining({
          machine: expect.objectContaining({
            domain: 'WALLET',
            reason: 'BALANCE_UNAVAILABLE',
          }),
          debug: expect.objectContaining({
            requestId: expect.any(String),
            entityId: 'token-1',
          }),
        }),
      }),
    ])
  })
})
