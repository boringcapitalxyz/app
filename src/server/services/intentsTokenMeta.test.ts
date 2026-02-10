import { beforeEach, describe, expect, it, vi } from 'vitest'

import { clearCacheForTests } from '../lib/cache'

const { oneClickTokensMock, intentTokenMetadataMock } = vi.hoisted(() => ({
  oneClickTokensMock: vi.fn(),
  intentTokenMetadataMock: vi.fn(),
}))

vi.mock('@/server/services/oneclickTokens', () => ({
  getOneClickTokenList: oneClickTokensMock,
}))

vi.mock('@/server/services/tokenMetadata', () => ({
  getIntentTokenMetadata: intentTokenMetadataMock,
}))

describe('getIntentsTokenMetaByIds', () => {
  beforeEach(() => {
    clearCacheForTests()
    oneClickTokensMock.mockReset()
    intentTokenMetadataMock.mockReset()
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
      contractAddress: undefined,
      icon: 'https://example.com/btc.png',
      transferAssetId: undefined,
    })

    expect(byId.get('1cs_v1:abc')).toEqual({
      id: '1cs_v1:abc',
      symbol: 'SOLX',
      decimals: 6,
      blockchain: 'sol',
      contractAddress: 'So11111111111111111111111111111111111111112',
      icon: 'https://example.com/solx.png',
      transferAssetId: '1cs_v1:abc',
    })

    expect(byId.get('nep141:unknown.token')).toEqual({
      id: 'nep141:unknown.token',
      symbol: 'UNK',
      decimals: 0,
      blockchain: 'unknown',
      icon: 'https://example.com/unk.png',
    })
  })
})
