import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { bucketsRouter } from './buckets'

import type { TRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'

const {
  canonicalizeBucketComponentAssetIdsMock,
  getBucketByIdMock,
  getBucketComparisonMock,
  getBucketComponentMarketStatsSnapshotByAssetIdMock,
  getCanonicalBucketComponentAssetIdMapMock,
  getFundingTokensMock,
  getIntentTokenMetadataMock,
  getOneClickTokenListMock,
  getTokenDisplayByAssetIdsMock,
  isOneClickAliasAssetIdMock,
  isOneClickConfiguredMock,
} = vi.hoisted(() => ({
  canonicalizeBucketComponentAssetIdsMock: vi.fn(),
  getBucketByIdMock: vi.fn(),
  getBucketComparisonMock: vi.fn(),
  getBucketComponentMarketStatsSnapshotByAssetIdMock: vi.fn(),
  getCanonicalBucketComponentAssetIdMapMock: vi.fn(),
  getFundingTokensMock: vi.fn(),
  getIntentTokenMetadataMock: vi.fn(),
  getOneClickTokenListMock: vi.fn(),
  getTokenDisplayByAssetIdsMock: vi.fn(),
  isOneClickAliasAssetIdMock: vi.fn(),
  isOneClickConfiguredMock: vi.fn(),
}))

vi.mock('@/server/services/componentAssetCanonicalization', () => ({
  canonicalizeBucketComponentAssetIds: canonicalizeBucketComponentAssetIdsMock,
  getCanonicalBucketComponentAssetIdMap:
    getCanonicalBucketComponentAssetIdMapMock,
  isOneClickAliasAssetId: isOneClickAliasAssetIdMock,
}))

vi.mock('@/server/services/fundingTokens', () => ({
  getFundingTokens: getFundingTokensMock,
}))

vi.mock('@/server/services/marketData', () => ({
  getBucketComparison: getBucketComparisonMock,
}))

vi.mock('@/server/services/oneclickTokens', () => ({
  getOneClickTokenList: getOneClickTokenListMock,
}))

vi.mock('@/server/services/tokenMetadata', () => ({
  getIntentTokenMetadata: getIntentTokenMetadataMock,
}))

vi.mock('@/server/services/bucketComponentMarketStats', () => ({
  getBucketComponentMarketStatsSnapshotByAssetId:
    getBucketComponentMarketStatsSnapshotByAssetIdMock,
}))

vi.mock('@/server/services/tokenDisplay', () => ({
  getTokenDisplayByAssetIds: getTokenDisplayByAssetIdsMock,
}))

vi.mock('@/server/store/buckets', () => ({
  createBucket: vi.fn(),
  getBucketById: getBucketByIdMock,
  listBuckets: vi.fn(),
}))

vi.mock('@/server/utils/oneclick', () => ({
  ONECLICK_NOT_CONFIGURED_MESSAGE: '1Click is not configured.',
  isOneClickConfigured: isOneClickConfiguredMock,
}))

function makeTestContext(session: TRPCContext['session'] = null): TRPCContext {
  return {
    request: new Request('http://localhost/trpc'),
    requestId: 'req-test-1',
    resHeaders: new Headers(),
    session,
  }
}

function makeCaller(session: TRPCContext['session'] = null) {
  const trpc = createTRPCRouter({ buckets: bucketsRouter })
  return trpc.createCaller(makeTestContext(session))
}

const baseBucket = {
  id: 'bucket-1',
  name: 'Bucket 1',
  description: '',
  riskTag: 'custom' as const,
  benchmarkIds: ['bitcoin'],
  components: [
    { assetId: 'asset-a', weightBps: 5000 },
    { assetId: 'asset-b', weightBps: 5000 },
  ],
}

beforeEach(() => {
  canonicalizeBucketComponentAssetIdsMock.mockResolvedValue([])
  getBucketByIdMock.mockResolvedValue(null)
  getBucketComparisonMock.mockReset()
  getBucketComponentMarketStatsSnapshotByAssetIdMock.mockResolvedValue({
    asOf: new Date('2026-01-01T00:00:00.000Z'),
    statsByAssetId: new Map(),
  })
  getCanonicalBucketComponentAssetIdMapMock.mockResolvedValue(new Map())
  getFundingTokensMock.mockResolvedValue([])
  getIntentTokenMetadataMock.mockResolvedValue(new Map())
  getOneClickTokenListMock.mockResolvedValue([])
  getTokenDisplayByAssetIdsMock.mockResolvedValue(new Map())
  isOneClickAliasAssetIdMock.mockReturnValue(false)
  isOneClickConfiguredMock.mockReturnValue(true)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('bucketsRouter app errors', () => {
  it('returns CONFIG.ONECLICK_NOT_CONFIGURED for component token lookup', async () => {
    isOneClickConfiguredMock.mockReturnValue(false)

    const caller = makeCaller()

    await expect(caller.buckets.componentTokens()).rejects.toMatchObject({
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

  it('returns structured bucket component duplicate errors on create', async () => {
    canonicalizeBucketComponentAssetIdsMock.mockResolvedValue([
      'asset-a',
      'asset-a',
    ])

    const caller = makeCaller({
      intentsUserId: 'user-1',
      chainType: 'near',
      address: 'alice.near',
    })

    await expect(
      caller.buckets.create({
        id: 'bucket-1',
        name: 'Bucket 1',
        components: [
          { assetId: 'asset-a', weightBps: 5000 },
          { assetId: 'asset-a', weightBps: 5000 },
        ],
      }),
    ).rejects.toMatchObject({
      cause: {
        appError: {
          machine: {
            domain: 'BUCKET',
            reason: 'COMPONENT_DUPLICATE',
          },
          debug: {
            fieldErrors: [
              {
                field: 'components',
                machine: {
                  domain: 'VALIDATION',
                  reason: 'FIELD_INVALID',
                },
              },
            ],
          },
        },
      },
    })
  })

  it('returns structured component mismatch validation on compare overrides', async () => {
    getBucketByIdMock.mockResolvedValue({
      bucket: baseBucket,
      pageConfig: {
        compareDays: 365,
        defaultSpendAmount: '100',
        defaultSlippageBps: 50,
      },
    })

    const caller = makeCaller()

    await expect(
      caller.buckets.compare({
        id: 'bucket-1',
        range: '1y',
        components: [{ assetId: 'asset-a', weightBps: 10_000 }],
      }),
    ).rejects.toMatchObject({
      cause: {
        appError: {
          machine: {
            domain: 'VALIDATION',
            reason: 'FIELD_INVALID',
          },
          debug: {
            fieldErrors: [
              {
                field: 'components',
                machine: {
                  domain: 'VALIDATION',
                  reason: 'FIELD_INVALID',
                },
              },
            ],
          },
        },
      },
    })
  })
})
