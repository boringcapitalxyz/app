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

describe('prepareQuoteLegs canonicalization', () => {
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

  it('accepts deterministic near alias overrides and resolves them to canonical component IDs', async () => {
    const { prepareQuoteLegs } = await import('./orders')

    const result = await prepareQuoteLegs(
      {
        bucketId: 'left-curve',
        componentsOverride: [
          { assetId: '1cs_v1:near:nep141:zec.omft.near', weightBps: 10_000 },
        ],
        fundingTokenId: 'nep141:usdt.tether-token.near',
        spendAmount: '1',
        slippageBps: 50,
      },
      async () => ({
        id: 'nep141:usdt.tether-token.near',
        symbol: 'USDT',
        name: 'USDT',
        decimals: 6,
      }),
    )

    expect(result.bucket.components[0]?.assetId).toBe('nep141:zec.omft.near')
    expect(result.legs[0]?.assetId).toBe('nep141:zec.omft.near')
    expect(getTokenDisplayByAssetIdsMock).toHaveBeenCalledWith([
      'nep141:zec.omft.near',
    ])
  })

  it('rejects duplicate overrides after canonicalization', async () => {
    const { prepareQuoteLegs } = await import('./orders')

    await expect(
      prepareQuoteLegs(
        {
          bucketId: 'left-curve',
          componentsOverride: [
            { assetId: 'nep141:zec.omft.near', weightBps: 5_000 },
            { assetId: '1cs_v1:near:nep141:zec.omft.near', weightBps: 5_000 },
          ],
          fundingTokenId: 'nep141:usdt.tether-token.near',
          spendAmount: '1',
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
          field: 'componentsOverride',
          machine: expect.objectContaining({
            domain: 'VALIDATION',
            reason: 'SNAPSHOT_COMPONENTS_DUPLICATE',
          }),
        }),
      ])
      return true
    })
  })
})
