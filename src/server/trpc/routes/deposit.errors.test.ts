import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { depositRouter } from './deposit'

import { isAppError } from '@/server/lib/errors/appError'
import { HTTPError } from '@/server/lib/http'
import { createTRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'

const {
  getIntentTokenMetadataMock,
  getOneClickTokenListMock,
  isOneClickConfiguredMock,
  oneClickQuoteMock,
  tokenIconSrcMock,
} = vi.hoisted(() => ({
  getIntentTokenMetadataMock: vi.fn(),
  getOneClickTokenListMock: vi.fn(),
  isOneClickConfiguredMock: vi.fn(),
  oneClickQuoteMock: vi.fn(),
  tokenIconSrcMock: vi.fn(),
}))

vi.mock('@/server/integrations/oneclick', () => ({
  oneClickQuote: oneClickQuoteMock,
  oneClickStatus: vi.fn(),
  oneClickSubmitDepositTx: vi.fn(),
}))

vi.mock('@/server/services/oneclickTokens', () => ({
  getOneClickTokenList: getOneClickTokenListMock,
}))

vi.mock('@/server/services/tokenMetadata', () => ({
  getIntentTokenMetadata: getIntentTokenMetadataMock,
}))

vi.mock('@/shared/domain/tokenIcons', () => ({
  getTokenIconSrc: tokenIconSrcMock,
}))

vi.mock('@/server/utils/oneclick', () => ({
  ONECLICK_NOT_CONFIGURED_MESSAGE: '1Click is not configured.',
  getOneClickAppFees: () => undefined,
  getOneClickDeadlineIso: () => '2026-01-01T00:30:00.000Z',
  getOneClickDefaults: () => ({ referral: undefined }),
  isOneClickConfigured: isOneClickConfiguredMock,
  normalizeOneClickChainSlug: (chain: string) => chain.trim().toLowerCase(),
  parseOneClickBridgeMinAmount: (message: string) =>
    message.match(/\bat least\s+(\d+)\b/i)?.[1] ?? null,
}))

function makeBridgeAmountTooLowError(minimumBase: string): HTTPError {
  return new HTTPError({
    message: `HTTP 400 Bad Request for https://1click.chaindefuser.com/v0/quote: Amount is too low for bridge, try at least ${minimumBase}`,
    status: 400,
    statusText: 'Bad Request',
    url: 'https://1click.chaindefuser.com/v0/quote',
    responseMessage: `Amount is too low for bridge, try at least ${minimumBase}`,
  })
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
  getIntentTokenMetadataMock.mockResolvedValue(new Map())
  getOneClickTokenListMock.mockResolvedValue([
    {
      assetId: 'nep141:usdt.tether-token.near',
      decimals: 6,
      blockchain: 'near',
      symbol: 'USDT',
      price: 1,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
    },
  ])
  isOneClickConfiguredMock.mockReturnValue(true)
  tokenIconSrcMock.mockReturnValue(undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('depositRouter app errors', () => {
  it('returns CONFIG.ONECLICK_NOT_CONFIGURED for token listing', async () => {
    isOneClickConfiguredMock.mockReturnValue(false)

    const trpc = createTRPCRouter({ deposit: depositRouter })
    const caller = trpc.createCaller(makeTestContext())

    await expect(caller.deposit.tokens()).rejects.toMatchObject({
      cause: {
        appError: {
          machine: {
            domain: 'CONFIG',
            reason: 'ONECLICK_NOT_CONFIGURED',
          },
        },
      },
    })
  })

  it('returns WALLET.NOT_CONNECTED when quote is requested without an intents account', async () => {
    const trpc = createTRPCRouter({ deposit: depositRouter })
    const caller = trpc.createCaller(makeTestContext())

    await expect(
      caller.deposit.quote({
        originAssetId: 'nep141:usdt.tether-token.near',
        destinationAssetId: 'nep141:usdt.tether-token.near',
        amount: '1',
        depositType: 'ORIGIN_CHAIN',
      }),
    ).rejects.toMatchObject({
      cause: {
        appError: {
          machine: {
            domain: 'WALLET',
            reason: 'NOT_CONNECTED',
          },
          debug: {
            fieldErrors: [
              {
                field: 'intentsAccountId',
                machine: {
                  domain: 'VALIDATION',
                  reason: 'FIELD_REQUIRED',
                },
              },
            ],
          },
        },
      },
    })
  })

  it('returns QUOTE.DEPOSIT_ADDRESS_MISSING_INTERNAL when the quote is incomplete', async () => {
    oneClickQuoteMock.mockResolvedValue({
      correlationId: 'cid-1',
      signature: 'sig-1',
      quote: {
        amountIn: '1000000',
        amountInFormatted: '1',
        amountOut: '1000000',
        amountOutFormatted: '1',
        timeEstimate: 15,
      },
    })

    const trpc = createTRPCRouter({ deposit: depositRouter })
    const caller = trpc.createCaller(makeTestContext())

    await expect(
      caller.deposit.quote({
        originAssetId: 'nep141:usdt.tether-token.near',
        destinationAssetId: 'nep141:usdt.tether-token.near',
        amount: '1',
        intentsAccountId: 'user.near',
        depositType: 'ORIGIN_CHAIN',
      }),
    ).rejects.toMatchObject({
      cause: {
        appError: {
          machine: {
            domain: 'QUOTE',
            reason: 'DEPOSIT_ADDRESS_MISSING_INTERNAL',
          },
        },
      },
    })
  })

  it('returns typed ROUTE_AMOUNT_TOO_SMALL quote errors for minimum bridge failures', async () => {
    oneClickQuoteMock.mockRejectedValue(makeBridgeAmountTooLowError('10000'))

    const trpc = createTRPCRouter({ deposit: depositRouter })
    const caller = trpc.createCaller(makeTestContext())

    await expect(
      caller.deposit.quote({
        originAssetId: 'nep141:usdt.tether-token.near',
        destinationAssetId: 'nep141:usdt.tether-token.near',
        amount: '1',
        intentsAccountId: 'user.near',
        depositType: 'ORIGIN_CHAIN',
      }),
    ).rejects.toSatisfy((error: unknown) => {
      expect(error).toMatchObject({
        cause: {
          appError: {
            machine: {
              domain: 'QUOTE',
              reason: 'ROUTE_AMOUNT_TOO_SMALL',
            },
          },
        },
      })

      const cause = (error as { cause?: unknown }).cause
      expect(isAppError(cause)).toBe(true)
      if (!isAppError(cause)) return false

      expect(cause.internalDebug).toMatchObject({
        input: {
          amountFailure: {
            kind: 'MIN_BRIDGE_AMOUNT',
            minimumBase: '10000',
            minimumDisplayAmount: '10000',
          },
        },
      })
      return true
    })
  })
})
