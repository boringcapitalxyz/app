import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import { bucketsRouter } from './buckets'

import { createTRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'

const PENGU_ASSET_ID =
  'nep141:sol-0xaad74c68eecfc9f8c5bdcea614f6167048c795ef.omdep.near'

const {
  getFundingTokensMock,
  getIntentTokenMetadataMock,
  getBucketByIdMock,
  getBucketComponentMarketStatsSnapshotByAssetIdMock,
  listBucketsMock,
  oneClickTokensMock,
  tokenIconSrcMock,
} = vi.hoisted(() => ({
  getFundingTokensMock: vi.fn(),
  getIntentTokenMetadataMock: vi.fn(),
  getBucketByIdMock: vi.fn(),
  getBucketComponentMarketStatsSnapshotByAssetIdMock: vi.fn(),
  listBucketsMock: vi.fn(),
  oneClickTokensMock: vi.fn(),
  tokenIconSrcMock: vi.fn(),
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

vi.mock('@/shared/domain/tokenIcons', () => ({
  getTokenIconSrc: tokenIconSrcMock,
}))

vi.mock('@/server/services/bucketComponentMarketStats', () => ({
  getBucketComponentMarketStatsSnapshotByAssetId:
    getBucketComponentMarketStatsSnapshotByAssetIdMock,
}))

vi.mock('@/server/store/buckets', () => ({
  createBucket: vi.fn(),
  getBucketById: getBucketByIdMock,
  listBuckets: listBucketsMock,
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
  getBucketComponentMarketStatsSnapshotByAssetIdMock.mockResolvedValue({
    asOf: new Date('2026-01-01T00:00:00.000Z'),
    statsByAssetId: new Map(),
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('bucketsRouter.list', () => {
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

    listBucketsMock.mockResolvedValue([
      {
        id: 'pengu',
        name: 'PENGU bucket',
        description: '',
        riskTag: 'custom',
        benchmarkIds: [],
        components: [{ assetId: PENGU_ASSET_ID, weightBps: 10_000 }],
      },
    ])

    const trpc = createTRPCRouter({ buckets: bucketsRouter })
    const caller = trpc.createCaller(makeTestContext())

    const res = await caller.buckets.list()

    expect(res[0]?.components[0]?.token?.symbol).toBe('PENGU')
  })

  it('includes CoinGecko stats when available', async () => {
    oneClickTokensMock.mockReturnValue([])
    getIntentTokenMetadataMock.mockResolvedValue(new Map())
    getBucketComponentMarketStatsSnapshotByAssetIdMock.mockResolvedValue({
      asOf: new Date('2026-01-01T00:00:00.000Z'),
      statsByAssetId: new Map([
        [
          'nep141:btc.omft.near',
          {
            priceUsd: 123,
            change1hPct: 1.5,
            change24hPct: -2.25,
            change7dPct: 7.75,
          },
        ],
      ]),
    })
    listBucketsMock.mockResolvedValue([
      {
        id: 'btc',
        name: 'BTC bucket',
        description: '',
        riskTag: 'custom',
        benchmarkIds: [],
        components: [{ assetId: 'nep141:btc.omft.near', weightBps: 10_000 }],
      },
    ])

    const trpc = createTRPCRouter({ buckets: bucketsRouter })
    const caller = trpc.createCaller(makeTestContext())
    const res = await caller.buckets.list()

    expect(res[0]?.components[0]?.priceUsd).toBe(123)
    expect(res[0]?.components[0]?.change1hPct).toBe(1.5)
    expect(res[0]?.components[0]?.change24hPct).toBe(-2.25)
    expect(res[0]?.components[0]?.change7dPct).toBe(7.75)
  })
})

describe('bucketsRouter.get', () => {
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

    getBucketByIdMock.mockResolvedValue({
      bucket: {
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

    const trpc = createTRPCRouter({ buckets: bucketsRouter })
    const caller = trpc.createCaller(makeTestContext())

    const res = await caller.buckets.get({ id: 'pengu' })

    expect(res.bucket.components[0]?.token?.symbol).toBe('PENGU')
  })
})

describe('bucketsRouter.componentTokens', () => {
  it('uses static token icon first, then metadata icon fallback', async () => {
    const now = Date.now()
    vi.useFakeTimers()
    vi.setSystemTime(new Date(now + 120_000))

    oneClickTokensMock.mockReturnValue([
      {
        assetId: 'nep141:usdt.tether-token.near',
        decimals: 6,
        blockchain: 'near',
        symbol: 'USDT',
        price: 0,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        assetId: 'spl:So11111111111111111111111111111111111111112',
        decimals: 6,
        blockchain: 'sol',
        symbol: 'USDT',
        price: 0,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
    ])
    getIntentTokenMetadataMock.mockResolvedValue(
      new Map([
        [
          'nep141:usdt.tether-token.near',
          { symbol: 'USDT', icon: 'https://example.com/near-usdt-meta.png' },
        ],
        [
          'spl:So11111111111111111111111111111111111111112',
          { symbol: 'USDT', icon: 'https://example.com/sol-usdt-meta.png' },
        ],
      ]),
    )
    tokenIconSrcMock.mockImplementation((assetId: string) => {
      if (assetId === 'nep141:usdt.tether-token.near') {
        return '/static/icons/tokens/usdt-static.svg'
      }
      return undefined
    })

    const trpc = createTRPCRouter({ buckets: bucketsRouter })
    const caller = trpc.createCaller(makeTestContext())
    const res = await caller.buckets.componentTokens()

    const nearUsdt = res.find((t) => t.id === 'nep141:usdt.tether-token.near')
    expect(nearUsdt?.icon).toBe('/static/icons/tokens/usdt-static.svg')

    const solUsdt = res.find(
      (t) => t.id === 'spl:So11111111111111111111111111111111111111112',
    )
    expect(solUsdt?.icon).toBe('https://example.com/sol-usdt-meta.png')
  })

  it('canonicalizes legacy 1cs component IDs to canonical bucket IDs', async () => {
    const now = Date.now()
    vi.useFakeTimers()
    vi.setSystemTime(new Date(now + 300_000))

    const legacyZecId =
      '1cs_v1:sol:spl:A7bdiYdS5GjqGFtxf17ppRHtDKPkkRqbKtR27dxvQXaS'
    const canonicalZecId = 'nep141:zec.omft.near'

    oneClickTokensMock.mockReturnValue([
      {
        assetId: legacyZecId,
        decimals: 8,
        blockchain: 'sol',
        symbol: 'ZEC',
        price: 0,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
    ])
    getIntentTokenMetadataMock.mockResolvedValue(
      new Map([
        [
          canonicalZecId,
          { symbol: 'ZEC', icon: 'https://example.com/zec.png' },
        ],
      ]),
    )
    tokenIconSrcMock.mockImplementation((assetId: string) => {
      if (assetId === canonicalZecId) {
        return '/static/icons/tokens/nep141%3Azec.omft.near.svg'
      }
      return undefined
    })

    const trpc = createTRPCRouter({ buckets: bucketsRouter })
    const caller = trpc.createCaller(makeTestContext())
    const res = await caller.buckets.componentTokens()

    expect(res).toEqual([
      expect.objectContaining({
        id: canonicalZecId,
        symbol: 'ZEC',
        icon: '/static/icons/tokens/nep141%3Azec.omft.near.svg',
      }),
    ])
  })

  it('canonicalizes NEAR omni token aliases to wrap.near and returns NEAR symbol', async () => {
    const now = Date.now()
    vi.useFakeTimers()
    vi.setSystemTime(new Date(now + 600_000))

    oneClickTokensMock.mockReturnValue([
      {
        assetId: 'nep245:v2_1.omni.hot.tg:56_SZzgw3HSudhZcTwPWUTi2RJB19t',
        decimals: 24,
        blockchain: 'near',
        symbol: 'NEAR',
        price: 0,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        assetId: 'nep141:wrap.near',
        decimals: 24,
        blockchain: 'near',
        symbol: 'wNEAR',
        price: 0,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
    ])
    getIntentTokenMetadataMock.mockResolvedValue(
      new Map([
        [
          'nep141:wrap.near',
          { symbol: 'wNEAR', icon: 'https://example.com/wnear.png' },
        ],
      ]),
    )
    tokenIconSrcMock.mockImplementation((assetId: string) => {
      if (assetId === 'nep141:wrap.near') {
        return '/static/icons/tokens/nep141%3Awrap.near.jpg'
      }
      return undefined
    })

    const trpc = createTRPCRouter({ buckets: bucketsRouter })
    const caller = trpc.createCaller(makeTestContext())
    const res = await caller.buckets.componentTokens()

    expect(res).toEqual([
      expect.objectContaining({
        id: 'nep141:wrap.near',
        symbol: 'NEAR',
        icon: '/static/icons/tokens/nep141%3Awrap.near.jpg',
      }),
    ])
  })
})
