import { beforeEach, describe, expect, it, vi } from 'vitest'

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

describe('getFundingTokens', () => {
  beforeEach(() => {
    vi.resetModules()
    oneClickTokensMock.mockReset()
    intentTokenMetadataMock.mockReset()
    tokenIconSrcMock.mockReset()
  })

  it('uses static token icon first, then metadata icon fallback', async () => {
    oneClickTokensMock.mockResolvedValue([
      {
        assetId: 'nep141:usdt.tether-token.near',
        decimals: 6,
        blockchain: 'near',
        symbol: 'USDT',
        price: 1,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        assetId: 'spl:So11111111111111111111111111111111111111112',
        decimals: 6,
        blockchain: 'Solana',
        symbol: 'USDT',
        price: 1,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
    ])
    intentTokenMetadataMock.mockResolvedValue(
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

    const { getFundingTokens } = await import('./fundingTokens')
    const tokens = await getFundingTokens()

    const nearUsdt = tokens.find(
      (t) => t.id === 'nep141:usdt.tether-token.near',
    )
    expect(nearUsdt?.icon).toBe('/static/icons/tokens/usdt-static.svg')

    const solUsdt = tokens.find(
      (t) => t.id === 'spl:So11111111111111111111111111111111111111112',
    )
    expect(solUsdt?.icon).toBe('https://example.com/sol-usdt-meta.png')
  })
})
