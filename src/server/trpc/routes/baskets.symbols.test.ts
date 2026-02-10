import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { basketsRouter } from './baskets'

import { createTRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'

const PENGU_ASSET_ID =
  'nep141:sol-0xaad74c68eecfc9f8c5bdcea614f6167048c795ef.omdep.near'

const {
  getFundingTokensMock,
  getIntentTokenMetadataMock,
  getBasketByIdMock,
  listBasketsMock,
  oneClickTokensMock,
} = vi.hoisted(() => ({
  getFundingTokensMock: vi.fn(),
  getIntentTokenMetadataMock: vi.fn(),
  getBasketByIdMock: vi.fn(),
  listBasketsMock: vi.fn(),
  oneClickTokensMock: vi.fn(),
}))

vi.mock('@/server/integrations/oneclick', () => ({
  oneClickQuote: vi.fn(),
  oneClickStatus: vi.fn(),
  oneClickSubmitDepositTx: vi.fn(),
  oneClickTokens: oneClickTokensMock,
}))

vi.mock('@/server/services/fundingTokens', () => ({
  getFundingTokens: getFundingTokensMock,
}))

vi.mock('@/server/services/tokenMetadata', () => ({
  getIntentTokenMetadata: getIntentTokenMetadataMock,
}))

vi.mock('@/server/store/baskets', () => ({
  createBasket: vi.fn(),
  getBasketById: getBasketByIdMock,
  listBaskets: listBasketsMock,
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

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('basketsRouter.list', () => {
  it('falls back to 1Click token symbols when intent metadata is missing', async () => {
    oneClickTokensMock.mockReturnValue([
      {
        assetId: PENGU_ASSET_ID,
        decimals: 18,
        blockchain: 'sol',
        symbol: 'PENGU',
        price: 0,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
    ])

    getIntentTokenMetadataMock.mockResolvedValue(new Map())

    listBasketsMock.mockResolvedValue([
      {
        id: 'pengu',
        name: 'PENGU bucket',
        description: '',
        riskTag: 'custom',
        benchmarkIds: [],
        components: [{ assetId: PENGU_ASSET_ID, weightBps: 10_000 }],
      },
    ])

    const trpc = createTRPCRouter({ baskets: basketsRouter })
    const caller = trpc.createCaller(makeTestContext())

    const res = await caller.baskets.list()

    expect(res[0]?.components[0]?.token?.symbol).toBe('PENGU')
  })
})

describe('basketsRouter.get', () => {
  it('falls back to 1Click token symbols when intent metadata is missing', async () => {
    oneClickTokensMock.mockReturnValue([
      {
        assetId: PENGU_ASSET_ID,
        decimals: 18,
        blockchain: 'sol',
        symbol: 'PENGU',
        price: 0,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
    ])

    getIntentTokenMetadataMock.mockResolvedValue(new Map())
    getFundingTokensMock.mockResolvedValue([])

    getBasketByIdMock.mockResolvedValue({
      basket: {
        id: 'pengu',
        name: 'PENGU bucket',
        description: '',
        riskTag: 'custom',
        benchmarkIds: [],
        components: [{ assetId: PENGU_ASSET_ID, weightBps: 10_000 }],
      },
      pageConfig: {
        compareDays: 365,
        defaultSpendAmount: '0',
        defaultSlippageBps: 50,
      },
    })

    const trpc = createTRPCRouter({ baskets: basketsRouter })
    const caller = trpc.createCaller(makeTestContext())

    const res = await caller.baskets.get({ id: 'pengu' })

    expect(res.basket.components[0]?.token?.symbol).toBe('PENGU')
  })
})
