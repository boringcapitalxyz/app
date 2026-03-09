import { beforeEach, describe, expect, it, vi } from 'vitest'

import { isAppError } from '@/server/lib/errors/appError'

const { getBucketByIdMock, getTokenDisplayByAssetIdsMock } = vi.hoisted(() => ({
  getBucketByIdMock: vi.fn(),
  getTokenDisplayByAssetIdsMock: vi.fn(),
}))

vi.mock('@/server/store/buckets', () => ({
  getBucketById: getBucketByIdMock,
}))

vi.mock('@/server/services/tokenDisplay', () => ({
  getTokenDisplayByAssetIds: getTokenDisplayByAssetIdsMock,
}))

describe('orders service errors', () => {
  beforeEach(() => {
    getBucketByIdMock.mockReset()
    getTokenDisplayByAssetIdsMock.mockReset()

    getBucketByIdMock.mockResolvedValue({
      bucket: {
        id: 'left-curve',
        name: 'Left Curve',
        description: 'test',
        riskTag: 'custom',
        benchmarkIds: [],
        components: [{ assetId: 'nep141:zec.omft.near', weightBps: 10_000 }],
      },
      pageConfig: {
        compareDays: 365,
        defaultSpendAmount: '0',
        defaultSlippageBps: 50,
      },
    })

    getTokenDisplayByAssetIdsMock.mockResolvedValue(
      new Map([['nep141:zec.omft.near', { symbol: 'ZEC' }]]),
    )
  })

  it('returns structured spendAmount validation errors', async () => {
    const { prepareQuoteLegs } = await import('./orders')

    await expect(
      prepareQuoteLegs(
        {
          bucketId: 'left-curve',
          fundingTokenId: 'nep141:usdt.tether-token.near',
          spendAmount: 'abc',
          slippageBps: 50,
        },
        async () => ({
          id: 'nep141:usdt.tether-token.near',
          symbol: 'USDT',
          name: 'USDT',
          decimals: 6,
        }),
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(isAppError(error)).toBe(true)
      if (!isAppError(error)) return false

      expect(error.appError.machine).toMatchObject({
        domain: 'VALIDATION',
        reason: 'FIELD_INVALID',
      })
      expect(error.appError.debug.fieldErrors).toEqual([
        expect.objectContaining({
          field: 'spendAmount',
          machine: expect.objectContaining({
            domain: 'VALIDATION',
            reason: 'INVALID_DECIMAL_STRING',
          }),
        }),
      ])
      return true
    })
  })

  it('returns structured unsupported token errors for multi-funding', async () => {
    const { prepareMultiSwapLegs } = await import('./orders')

    await expect(
      prepareMultiSwapLegs(
        {
          bucketId: 'left-curve',
          fundingAllocations: [
            {
              fundingTokenId: 'missing-token',
              amountBase: 1_000_000n,
            },
          ],
        },
        async () => undefined,
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(isAppError(error)).toBe(true)
      if (!isAppError(error)) return false

      expect(error.appError.machine).toMatchObject({
        domain: 'WALLET',
        reason: 'TRANSFER_ASSET_UNSUPPORTED',
      })
      expect(error.appError.debug.entityId).toBe('missing-token')
      return true
    })
  })

  it('returns structured missing allocation errors for multi-funding', async () => {
    const { prepareMultiSwapLegs } = await import('./orders')

    await expect(
      prepareMultiSwapLegs(
        {
          bucketId: 'left-curve',
          fundingAllocations: [],
        },
        async () => undefined,
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(isAppError(error)).toBe(true)
      if (!isAppError(error)) return false

      expect(error.appError.machine).toMatchObject({
        domain: 'ORDER',
        reason: 'FUNDING_ALLOCATIONS_MISSING',
      })
      return true
    })
  })
})
