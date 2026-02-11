import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { depositRouter } from './deposit'

import { createTRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'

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

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('depositRouter.tokens', () => {
  it('includes supported non-NEAR chains and derives transferAssetId when possible', async () => {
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
        contractAddress: 'So11111111111111111111111111111111111111112',
      },
      {
        assetId: 'erc20:0xdAC17F958D2ee523a2206206994597C13D831ec7',
        decimals: 6,
        blockchain: 'Ethereum',
        symbol: 'USDT',
        price: 1,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
        contractAddress: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
      },
      {
        assetId: '1cs_v1:base:erc20:0x0000000000000000000000000000000000000001',
        decimals: 6,
        blockchain: 'base',
        symbol: 'USDC',
        price: 1,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
        contractAddress: '0x0000000000000000000000000000000000000001',
      },
      {
        assetId: 'erc20:0x0000000000000000000000000000000000000003',
        decimals: 6,
        blockchain: 'Base',
        symbol: 'USDC',
        price: 1,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        assetId: 'erc20:0x0000000000000000000000000000000000000002',
        decimals: 18,
        blockchain: 'Ethereum',
        symbol: 'DAI',
        price: 1,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
        contractAddress: '0x0000000000000000000000000000000000000002',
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

    const trpc = createTRPCRouter({ deposit: depositRouter })
    const caller = trpc.createCaller(makeTestContext())

    const tokens = await caller.deposit.tokens()

    const ids = new Set(tokens.map((t) => t.id))
    expect(ids.has('nep141:usdt.tether-token.near')).toBe(true)
    expect(ids.has('spl:So11111111111111111111111111111111111111112')).toBe(
      true,
    )
    expect(ids.has('erc20:0xdAC17F958D2ee523a2206206994597C13D831ec7')).toBe(
      true,
    )
    expect(
      ids.has('1cs_v1:base:erc20:0x0000000000000000000000000000000000000001'),
    ).toBe(true)
    expect(ids.has('erc20:0x0000000000000000000000000000000000000003')).toBe(
      true,
    )

    // Only USDC/USDT are allowed.
    expect(ids.has('erc20:0x0000000000000000000000000000000000000002')).toBe(
      false,
    )

    const baseUsdc = tokens.find((t) => t.id.startsWith('1cs_v1:base:erc20:'))
    expect(baseUsdc?.blockchain).toBe('base')
    expect(baseUsdc?.transferAssetId).toBe(baseUsdc?.id)

    const baseUsdcFromErc20 = tokens.find(
      (t) => t.id === 'erc20:0x0000000000000000000000000000000000000003',
    )
    expect(baseUsdcFromErc20?.blockchain).toBe('base')
    expect(baseUsdcFromErc20?.transferAssetId).toBe(
      '1cs_v1:base:erc20:0x0000000000000000000000000000000000000003',
    )

    const nearUsdt = tokens.find(
      (t) => t.id === 'nep141:usdt.tether-token.near',
    )
    expect(nearUsdt?.blockchain).toBe('near')
    expect(nearUsdt?.icon).toBe('/static/icons/tokens/usdt-static.svg')
    expect(nearUsdt?.priceUsd).toBe(1)
    expect(nearUsdt?.transferAssetId).toBe(
      '1cs_v1:near:nep141:usdt.tether-token.near',
    )

    const solUsdt = tokens.find((t) => t.id.startsWith('spl:'))
    expect(solUsdt?.blockchain).toBe('sol')
    expect(solUsdt?.icon).toBe('https://example.com/sol-usdt-meta.png')
    expect(solUsdt?.priceUsd).toBe(1)
    expect(solUsdt?.transferAssetId).toBe(
      '1cs_v1:sol:spl:So11111111111111111111111111111111111111112',
    )

    const ethUsdt = tokens.find((t) => t.id.startsWith('erc20:'))
    expect(ethUsdt?.blockchain).toBe('eth')
    expect(ethUsdt?.priceUsd).toBe(1)
    expect(ethUsdt?.transferAssetId).toBe(
      '1cs_v1:eth:erc20:0xdAC17F958D2ee523a2206206994597C13D831ec7',
    )
  })
})
