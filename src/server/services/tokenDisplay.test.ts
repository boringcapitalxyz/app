import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getOneClickTokenListMock,
  getIntentTokenMetadataMock,
  getTokenIconSrcMock,
  isOneClickConfiguredMock,
} = vi.hoisted(() => ({
  getOneClickTokenListMock: vi.fn(),
  getIntentTokenMetadataMock: vi.fn(),
  getTokenIconSrcMock: vi.fn(),
  isOneClickConfiguredMock: vi.fn(),
}))

vi.mock('@/server/services/oneclickTokens', () => ({
  getOneClickTokenList: getOneClickTokenListMock,
}))

vi.mock('@/server/services/tokenMetadata', () => ({
  getIntentTokenMetadata: getIntentTokenMetadataMock,
}))

vi.mock('@/shared/domain/tokenIcons', () => ({
  getTokenIconSrc: getTokenIconSrcMock,
}))

vi.mock('@/server/utils/oneclick', () => ({
  isOneClickConfigured: isOneClickConfiguredMock,
}))

describe('getTokenDisplayByAssetIds', () => {
  beforeEach(() => {
    getOneClickTokenListMock.mockReset()
    getIntentTokenMetadataMock.mockReset()
    getTokenIconSrcMock.mockReset()
    isOneClickConfiguredMock.mockReset()
    isOneClickConfiguredMock.mockReturnValue(false)
  })

  it('resolves deterministic near aliases through canonical metadata', async () => {
    const { getTokenDisplayByAssetIds } = await import('./tokenDisplay')

    const legacyAlias = '1cs_v1:near:nep141:zec.omft.near'
    const canonicalId = 'nep141:zec.omft.near'

    getIntentTokenMetadataMock.mockResolvedValue(
      new Map([
        [canonicalId, { symbol: 'ZEC', icon: 'https://example.com/zec.png' }],
      ]),
    )
    getTokenIconSrcMock.mockImplementation((assetId: string) => {
      if (assetId === canonicalId) return '/static/icons/tokens/zec-static.svg'
      return undefined
    })

    const tokenById = await getTokenDisplayByAssetIds([legacyAlias])
    expect(tokenById.get(legacyAlias)).toEqual({
      symbol: 'ZEC',
      icon: '/static/icons/tokens/zec-static.svg',
    })
    expect(getOneClickTokenListMock).not.toHaveBeenCalled()
  })

  it('displays wrapped NEAR as NEAR even when metadata symbol is wNEAR', async () => {
    const { getTokenDisplayByAssetIds } = await import('./tokenDisplay')

    getIntentTokenMetadataMock.mockResolvedValue(
      new Map([
        [
          'nep141:wrap.near',
          { symbol: 'wNEAR', icon: 'https://example.com/wnear.png' },
        ],
      ]),
    )

    const tokenById = await getTokenDisplayByAssetIds(['nep141:wrap.near'])
    expect(tokenById.get('nep141:wrap.near')).toEqual({
      symbol: 'NEAR',
      icon: 'https://example.com/wnear.png',
    })
  })
})
