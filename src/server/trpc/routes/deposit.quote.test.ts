import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import { depositRouter } from './deposit'

import { createTRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'

const { oneClickQuoteMock, intentTokenMetadataMock } = vi.hoisted(() => ({
  oneClickQuoteMock: vi.fn(),
  intentTokenMetadataMock: vi.fn(),
}))

vi.mock('@/server/integrations/oneclick', () => ({
  oneClickQuote: oneClickQuoteMock,
  oneClickTokens: vi.fn(() => [
    {
      assetId: 'nep141:usdt.tether-token.near',
      decimals: 6,
      blockchain: 'near',
      symbol: 'USDT',
      price: 1,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
    },
  ]),
  oneClickSubmitDepositTx: vi.fn(),
  oneClickStatus: vi.fn(),
}))

vi.mock('@/server/services/tokenMetadata', () => ({
  getIntentTokenMetadata: intentTokenMetadataMock,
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

beforeAll(async () => {
  process.env.ONECLICK_BASE_URL = 'https://example.com'

  const { resetServerEnvForTests } = await import('@/server/env')
  resetServerEnvForTests()
})

beforeEach(() => {
  intentTokenMetadataMock.mockResolvedValue(new Map())
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('depositRouter.quote', () => {
  it('requests EXACT_INPUT for explicit amounts and falls back min amounts', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'))

    oneClickQuoteMock.mockResolvedValue({
      correlationId: 'cid_1',
      timestamp: '2026-01-01T00:00:00.000Z',
      signature: 'sig_1',
      quote: {
        depositAddress: 'deposit.near',
        amountIn: '50000000',
        amountInFormatted: '50',
        amountInUsd: '50',
        amountOut: '100',
        amountOutFormatted: '100',
        amountOutUsd: '100',
        timeEstimate: 42,
      },
    })

    const trpc = createTRPCRouter({ deposit: depositRouter })
    const caller = trpc.createCaller(makeTestContext())

    const res = await caller.deposit.quote({
      originAssetId: 'nep141:usdt.tether-token.near',
      destinationAssetId: 'nep141:usdt.tether-token.near',
      amount: '50',
      slippageBps: 50,
      intentsAccountId: 'user.near',
      depositType: 'ORIGIN_CHAIN',
    })

    expect(oneClickQuoteMock).toHaveBeenCalledTimes(1)
    const requestBody = oneClickQuoteMock.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >

    expect(requestBody.swapType).toBe('EXACT_INPUT')
    expect(requestBody.amount).toBe('50000000')
    expect(res.minAmountIn).toBe('50000000')
    expect(res.minAmountInFormatted).toBe('50')
    expect(res.minAmountOut).toBe('100')

    // Default deadline is 30 minutes from now, unless overridden via env.
    expect(res.deadline).toBe('2026-01-01T00:30:00.000Z')
  })

  it('keeps FLEX_INPUT for probe quotes when amount is omitted', async () => {
    oneClickQuoteMock.mockResolvedValue({
      correlationId: 'cid_2',
      timestamp: '2026-01-01T00:00:00.000Z',
      signature: 'sig_2',
      quote: {
        depositAddress: 'deposit.near',
        amountIn: '1000000',
        amountInFormatted: '1',
        amountInUsd: '1',
        minAmountIn: '990000',
        amountOut: '1',
        amountOutFormatted: '1',
        amountOutUsd: '1',
        minAmountOut: '1',
        timeEstimate: 42,
      },
    })

    const trpc = createTRPCRouter({ deposit: depositRouter })
    const caller = trpc.createCaller(makeTestContext())

    await caller.deposit.quote({
      originAssetId: 'nep141:usdt.tether-token.near',
      destinationAssetId: 'nep141:usdt.tether-token.near',
      slippageBps: 50,
      intentsAccountId: 'user.near',
      depositType: 'ORIGIN_CHAIN',
    })

    const requestBody = oneClickQuoteMock.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >

    expect(requestBody.swapType).toBe('FLEX_INPUT')
    expect(requestBody.amount).toBe('1000000')
  })
})
