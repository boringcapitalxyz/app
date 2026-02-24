import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  canonicalizeNearNep141AssetId,
  canonicalizeWeightedAssetComponents,
  getCanonicalBucketComponentAssetIdMap,
  mergeDuplicateWeightedAssetComponents,
} from './componentAssetCanonicalization'

const { getOneClickTokenListMock, isOneClickConfiguredMock } = vi.hoisted(
  () => ({
    getOneClickTokenListMock: vi.fn(),
    isOneClickConfiguredMock: vi.fn(),
  }),
)

vi.mock('@/server/services/oneclickTokens', () => ({
  getOneClickTokenList: getOneClickTokenListMock,
}))

vi.mock('@/server/utils/oneclick', () => ({
  isOneClickConfigured: isOneClickConfiguredMock,
}))

describe('componentAssetCanonicalization', () => {
  beforeEach(() => {
    getOneClickTokenListMock.mockReset()
    isOneClickConfiguredMock.mockReset()
    isOneClickConfiguredMock.mockReturnValue(true)
  })

  it('canonicalizes 1cs near nep141 aliases deterministically', () => {
    expect(
      canonicalizeNearNep141AssetId('1cs_v1:near:nep141:zec.omft.near'),
    ).toBe('nep141:zec.omft.near')
    expect(canonicalizeNearNep141AssetId('nep141:zec.omft.near')).toBe(
      'nep141:zec.omft.near',
    )
  })

  it('maps resolvable 1cs aliases to canonical bucket component IDs by symbol', async () => {
    const legacyId =
      '1cs_v1:sol:spl:A7bdiYdS5GjqGFtxf17ppRHtDKPkkRqbKtR27dxvQXaS'

    getOneClickTokenListMock.mockResolvedValue([
      {
        assetId: legacyId,
        decimals: 8,
        blockchain: 'sol',
        symbol: 'ZEC',
        price: 1000,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
    ])

    const canonicalByAssetId = await getCanonicalBucketComponentAssetIdMap([
      legacyId,
      'nep141:btc.omft.near',
    ])

    expect(canonicalByAssetId.get(legacyId)).toBe('nep141:zec.omft.near')
    expect(canonicalByAssetId.get('nep141:btc.omft.near')).toBe(
      'nep141:btc.omft.near',
    )
  })

  it('keeps unresolved 1cs aliases unchanged', async () => {
    const unknownLegacyId = '1cs_v1:sol:spl:UnknownMint'
    getOneClickTokenListMock.mockResolvedValue([
      {
        assetId: unknownLegacyId,
        decimals: 9,
        blockchain: 'sol',
        symbol: 'UNKNOWN',
        price: 1,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
    ])

    const canonicalByAssetId = await getCanonicalBucketComponentAssetIdMap([
      unknownLegacyId,
    ])

    expect(canonicalByAssetId.get(unknownLegacyId)).toBe(unknownLegacyId)
  })

  it('canonicalizes weighted component entries', async () => {
    const canonical = await canonicalizeWeightedAssetComponents([
      { assetId: '1cs_v1:near:nep141:zec.omft.near', weightBps: 4000 },
      { assetId: 'nep141:btc.omft.near', weightBps: 6000 },
    ])

    expect(canonical).toEqual([
      { assetId: 'nep141:zec.omft.near', weightBps: 4000 },
      { assetId: 'nep141:btc.omft.near', weightBps: 6000 },
    ])
  })

  it('merges duplicate weighted entries after canonicalization', () => {
    expect(
      mergeDuplicateWeightedAssetComponents([
        { assetId: 'nep141:zec.omft.near', weightBps: 2500 },
        { assetId: 'nep141:zec.omft.near', weightBps: 2500 },
        { assetId: 'nep141:btc.omft.near', weightBps: 5000 },
      ]),
    ).toEqual([
      { assetId: 'nep141:zec.omft.near', weightBps: 5000 },
      { assetId: 'nep141:btc.omft.near', weightBps: 5000 },
    ])
  })
})
