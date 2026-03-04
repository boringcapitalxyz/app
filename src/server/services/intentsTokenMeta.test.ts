import { beforeEach, describe, expect, it, vi } from 'vitest'

import { clearCacheForTests } from '../lib/cache'

const { oneClickTokensMock, intentTokenMetadataMock, tokenIconSrcMock } =
  vi.hoisted(() => ({
    oneClickTokensMock: vi.fn(),
    intentTokenMetadataMock: vi.fn(),
    tokenIconSrcMock: vi.fn(),
  }))

vi.mock('@/server/services/oneclickTokens', () => ({
  getOneClickTokenList: oneClickTokensMock,
}))

vi.mock('@/server/services/tokenMetadata', () => ({
  getIntentTokenMetadata: intentTokenMetadataMock,
}))

vi.mock('@/shared/domain/tokenIcons', () => ({
  getTokenIconSrc: tokenIconSrcMock,
}))

describe('getIntentsTokenMetaByIds', () => {
  beforeEach(() => {
    clearCacheForTests()
    oneClickTokensMock.mockReset()
    intentTokenMetadataMock.mockReset()
    tokenIconSrcMock.mockReset()
  })

  it('returns 1Click token metadata when available and falls back for unknown tokens', async () => {
    const { getIntentsTokenMetaByIds } = await import('./intentsTokenMeta')

    oneClickTokensMock.mockResolvedValue([
      {
        assetId: 'nep141:btc.omft.near',
        decimals: 8,
        blockchain: 'near',
        symbol: 'BTC',
        price: 50_000,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        assetId: '1cs_v1:abc',
        decimals: 6,
        blockchain: 'Solana',
        symbol: 'SOLX',
        price: 1,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
        contractAddress: 'So11111111111111111111111111111111111111112',
      },
    ])

    intentTokenMetadataMock.mockResolvedValue(
      new Map([
        [
          'nep141:btc.omft.near',
          { symbol: 'WBTC', icon: 'https://example.com/btc.png' },
        ],
        [
          'nep141:unknown.token',
          { symbol: 'UNK', icon: 'https://example.com/unk.png' },
        ],
        [
          '1cs_v1:abc',
          { symbol: 'SOLX', icon: 'https://example.com/solx.png' },
        ],
      ]),
    )
    tokenIconSrcMock.mockImplementation((assetId: string) => {
      if (assetId === 'nep141:btc.omft.near') {
        return '/static/icons/tokens/btc-static.svg'
      }
      if (assetId === 'nep141:unknown.token') {
        return '/static/icons/tokens/unk-static.svg'
      }
      return undefined
    })

    const tokens = await getIntentsTokenMetaByIds([
      'nep141:unknown.token',
      'nep141:btc.omft.near',
      '1cs_v1:abc',
    ])

    const byId = new Map(tokens.map((t) => [t.id, t]))

    expect(byId.get('nep141:btc.omft.near')).toEqual({
      id: 'nep141:btc.omft.near',
      symbol: 'WBTC',
      decimals: 8,
      blockchain: 'near',
      priceUsd: 50_000,
      contractAddress: undefined,
      icon: '/static/icons/tokens/btc-static.svg',
      transferAssetId: undefined,
    })

    expect(byId.get('1cs_v1:abc')).toEqual({
      id: '1cs_v1:abc',
      symbol: 'SOLX',
      decimals: 6,
      blockchain: 'sol',
      priceUsd: 1,
      contractAddress: 'So11111111111111111111111111111111111111112',
      icon: 'https://example.com/solx.png',
      transferAssetId: '1cs_v1:abc',
    })

    expect(byId.get('nep141:unknown.token')).toEqual({
      id: 'nep141:unknown.token',
      symbol: 'UNK',
      decimals: 0,
      blockchain: 'unknown',
      icon: '/static/icons/tokens/unk-static.svg',
    })
  })

  it('resolves deterministic near aliases via canonical metadata', async () => {
    const { getIntentsTokenMetaByIds } = await import('./intentsTokenMeta')

    const legacyAlias = '1cs_v1:near:nep141:zec.omft.near'
    const canonicalId = 'nep141:zec.omft.near'

    oneClickTokensMock.mockResolvedValue([])
    intentTokenMetadataMock.mockResolvedValue(
      new Map([
        [canonicalId, { symbol: 'ZEC', icon: 'https://example.com/zec.png' }],
      ]),
    )
    tokenIconSrcMock.mockImplementation((assetId: string) => {
      if (assetId === canonicalId) return '/static/icons/tokens/zec-static.svg'
      return undefined
    })

    const tokens = await getIntentsTokenMetaByIds([legacyAlias])
    expect(tokens).toEqual([
      {
        id: legacyAlias,
        symbol: 'ZEC',
        decimals: 0,
        blockchain: 'unknown',
        icon: '/static/icons/tokens/zec-static.svg',
      },
    ])
  })

  it('displays wrapped NEAR metadata as NEAR', async () => {
    const { getIntentsTokenMetaByIds } = await import('./intentsTokenMeta')

    oneClickTokensMock.mockResolvedValue([
      {
        assetId: 'nep141:wrap.near',
        decimals: 24,
        blockchain: 'near',
        symbol: 'wNEAR',
        price: 7,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
    ])
    intentTokenMetadataMock.mockResolvedValue(
      new Map([
        [
          'nep141:wrap.near',
          { symbol: 'wNEAR', icon: 'https://example.com/wnear.png' },
        ],
      ]),
    )

    const tokens = await getIntentsTokenMetaByIds(['nep141:wrap.near'])
    expect(tokens).toEqual([
      {
        id: 'nep141:wrap.near',
        symbol: 'NEAR',
        decimals: 24,
        blockchain: 'near',
        priceUsd: 7,
        contractAddress: undefined,
        icon: 'https://example.com/wnear.png',
        transferAssetId: undefined,
      },
    ])
  })
})
