import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { portfolioRouter } from './portfolio'

import type { TRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'

const {
  canonicalizeWeightedAssetComponentsMock,
  createInvestmentForBucketMock,
  getBucketByIdMock,
  mergeDuplicateWeightedAssetComponentsMock,
} = vi.hoisted(() => ({
  canonicalizeWeightedAssetComponentsMock: vi.fn(),
  createInvestmentForBucketMock: vi.fn(),
  getBucketByIdMock: vi.fn(),
  mergeDuplicateWeightedAssetComponentsMock: vi.fn(),
}))

vi.mock('@/server/services/componentAssetCanonicalization', () => ({
  canonicalizeWeightedAssetComponents: canonicalizeWeightedAssetComponentsMock,
  mergeDuplicateWeightedAssetComponents:
    mergeDuplicateWeightedAssetComponentsMock,
}))

vi.mock('@/server/store/buckets', () => ({
  getBucketById: getBucketByIdMock,
  listBuckets: vi.fn(),
}))

vi.mock('@/server/store/investments', () => ({
  createInvestmentForBucket: createInvestmentForBucketMock,
  getInvestmentById: vi.fn(),
  listInvestmentsByAccount: vi.fn(),
}))

const baseBucketRecord = {
  bucket: {
    id: 'bucket-1',
    name: 'Bucket 1',
    description: '',
    riskTag: 'custom' as const,
    benchmarkIds: ['bitcoin'],
    components: [
      { assetId: 'asset-a', weightBps: 5_000 },
      { assetId: 'asset-b', weightBps: 5_000 },
    ],
  },
  pageConfig: {
    compareDays: 365,
    defaultSpendAmount: '100',
    defaultSlippageBps: 50,
  },
}

function makeTestContext(session: TRPCContext['session']): TRPCContext {
  return {
    request: new Request('http://localhost/trpc'),
    requestId: 'req-portfolio-test',
    resHeaders: new Headers(),
    session,
  }
}

function makeCaller(session: TRPCContext['session']) {
  const trpc = createTRPCRouter({ portfolio: portfolioRouter })
  return trpc.createCaller(makeTestContext(session))
}

beforeEach(() => {
  canonicalizeWeightedAssetComponentsMock.mockReset()
  createInvestmentForBucketMock.mockReset()
  getBucketByIdMock.mockReset()
  mergeDuplicateWeightedAssetComponentsMock.mockReset()

  canonicalizeWeightedAssetComponentsMock.mockImplementation(
    (components: unknown) => Promise.resolve(components),
  )
  createInvestmentForBucketMock.mockResolvedValue({ id: 'investment-1' })
  getBucketByIdMock.mockResolvedValue(baseBucketRecord)
  mergeDuplicateWeightedAssetComponentsMock.mockImplementation(
    (components: unknown) => components,
  )
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('portfolioRouter.createInvestment app errors', () => {
  const session = {
    intentsUserId: 'user-1',
    chainType: 'near' as const,
    address: 'alice.near',
  }

  it('returns BUCKET.NOT_FOUND when the bucket record is missing', async () => {
    getBucketByIdMock.mockResolvedValue(null)

    const caller = makeCaller(session)

    await expect(
      caller.portfolio.createInvestment({
        bucketId: 'bucket-missing',
      }),
    ).rejects.toMatchObject({
      cause: {
        appError: {
          machine: {
            domain: 'BUCKET',
            reason: 'NOT_FOUND',
          },
          debug: {
            entityId: 'bucket-missing',
          },
        },
      },
    })
    expect(createInvestmentForBucketMock).not.toHaveBeenCalled()
  })

  it('returns structured duplicate component validation', async () => {
    canonicalizeWeightedAssetComponentsMock
      .mockResolvedValueOnce(baseBucketRecord.bucket.components)
      .mockResolvedValueOnce([
        { assetId: 'asset-a', weightBps: 6_000 },
        { assetId: 'asset-a', weightBps: 4_000 },
      ])

    const caller = makeCaller(session)

    await expect(
      caller.portfolio.createInvestment({
        bucketId: 'bucket-1',
        components: [
          { assetId: 'asset-a', weightBps: 6_000 },
          { assetId: 'asset-a', weightBps: 4_000 },
        ],
      }),
    ).rejects.toMatchObject({
      cause: {
        appError: {
          machine: {
            domain: 'VALIDATION',
            reason: 'SNAPSHOT_COMPONENTS_DUPLICATE',
          },
          debug: {
            fieldErrors: [
              {
                field: 'components',
                machine: {
                  domain: 'VALIDATION',
                  reason: 'SNAPSHOT_COMPONENTS_DUPLICATE',
                },
              },
            ],
          },
        },
      },
    })
    expect(createInvestmentForBucketMock).not.toHaveBeenCalled()
  })

  it('returns structured component mismatch validation', async () => {
    canonicalizeWeightedAssetComponentsMock
      .mockResolvedValueOnce(baseBucketRecord.bucket.components)
      .mockResolvedValueOnce([
        { assetId: 'asset-a', weightBps: 5_000 },
        { assetId: 'asset-c', weightBps: 5_000 },
      ])

    const caller = makeCaller(session)

    await expect(
      caller.portfolio.createInvestment({
        bucketId: 'bucket-1',
        components: [
          { assetId: 'asset-a', weightBps: 5_000 },
          { assetId: 'asset-c', weightBps: 5_000 },
        ],
      }),
    ).rejects.toMatchObject({
      cause: {
        appError: {
          machine: {
            domain: 'VALIDATION',
            reason: 'SNAPSHOT_COMPONENTS_MISMATCH',
          },
          debug: {
            fieldErrors: [
              {
                field: 'components',
                machine: {
                  domain: 'VALIDATION',
                  reason: 'SNAPSHOT_COMPONENTS_MISMATCH',
                },
              },
            ],
          },
        },
      },
    })
    expect(createInvestmentForBucketMock).not.toHaveBeenCalled()
  })

  it('returns structured total-weight validation', async () => {
    canonicalizeWeightedAssetComponentsMock
      .mockResolvedValueOnce(baseBucketRecord.bucket.components)
      .mockResolvedValueOnce([
        { assetId: 'asset-a', weightBps: 2_000 },
        { assetId: 'asset-b', weightBps: 2_000 },
      ])

    const caller = makeCaller(session)

    await expect(
      caller.portfolio.createInvestment({
        bucketId: 'bucket-1',
        components: [
          { assetId: 'asset-a', weightBps: 2_000 },
          { assetId: 'asset-b', weightBps: 2_000 },
        ],
      }),
    ).rejects.toMatchObject({
      cause: {
        appError: {
          machine: {
            domain: 'VALIDATION',
            reason: 'WEIGHTS_TOTAL_INVALID',
          },
          debug: {
            fieldErrors: [
              {
                field: 'components',
                machine: {
                  domain: 'VALIDATION',
                  reason: 'WEIGHTS_TOTAL_INVALID',
                },
              },
            ],
          },
        },
      },
    })
    expect(createInvestmentForBucketMock).not.toHaveBeenCalled()
  })
})
