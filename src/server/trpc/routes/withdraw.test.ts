import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { withdrawRouter } from './withdraw'

import { createTRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'

const {
  oneClickQuoteMock,
  oneClickStatusMock,
  getOneClickTokenListMock,
  getIntentsBalanceMock,
  getIntentTokenMetadataMock,
} = vi.hoisted(() => ({
  oneClickQuoteMock: vi.fn(),
  oneClickStatusMock: vi.fn(),
  getOneClickTokenListMock: vi.fn(),
  getIntentsBalanceMock: vi.fn(),
  getIntentTokenMetadataMock: vi.fn(),
}))

vi.mock('@/server/integrations/oneclick', () => ({
  oneClickQuote: oneClickQuoteMock,
  oneClickStatus: oneClickStatusMock,
  oneClickSubmitDepositTx: vi.fn(),
  oneClickTokens: vi.fn(),
}))

vi.mock('@/server/services/wallet', () => ({
  getIntentsBalance: getIntentsBalanceMock,
}))

vi.mock('@/server/services/oneclickTokens', () => ({
  getOneClickTokenList: getOneClickTokenListMock,
}))

vi.mock('@/server/services/tokenMetadata', () => ({
  getIntentTokenMetadata: getIntentTokenMetadataMock,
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
  vi.restoreAllMocks()
  oneClickQuoteMock.mockReset()
  oneClickStatusMock.mockReset()
  getOneClickTokenListMock.mockReset()
  getIntentsBalanceMock.mockReset()
  getIntentTokenMetadataMock.mockReset()
})

function createCaller() {
  const trpc = createTRPCRouter({ withdraw: withdrawRouter })
  return trpc.createCaller(makeTestContext())
}

function mockTokenList() {
  getOneClickTokenListMock.mockResolvedValue([
    {
      assetId: 'nep141:usdc.near',
      decimals: 6,
      blockchain: 'near',
      symbol: 'USDC',
      price: 1,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      assetId: '1cs_v1:eth:erc20:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      decimals: 6,
      blockchain: 'eth',
      symbol: 'USDC',
      price: 1,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      contractAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    },
  ])
}

describe('withdrawRouter', () => {
  it('routeTokens returns only 1Click symbol-matched routes and hides unsupported chains', async () => {
    getOneClickTokenListMock.mockResolvedValue([
      {
        assetId: 'nep141:btc.omft.near',
        decimals: 8,
        blockchain: 'btc',
        symbol: 'BTC',
        price: 1,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        assetId: 'nep141:nbtc.bridge.near',
        decimals: 8,
        blockchain: 'near',
        symbol: 'BTC',
        price: 1,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        assetId: 'nep141:btc-hl.omft.near',
        decimals: 8,
        blockchain: 'hyperliquid',
        symbol: 'BTC',
        price: 1,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        assetId: 'nep141:usdc.near',
        decimals: 6,
        blockchain: 'near',
        symbol: 'USDC',
        price: 1,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
    ])
    getIntentTokenMetadataMock.mockResolvedValue(
      new Map([
        ['nep141:btc.omft.near', { symbol: 'BTC', icon: '/btc-a.svg' }],
        ['nep141:nbtc.bridge.near', { symbol: 'BTC', icon: '/btc-b.svg' }],
      ]),
    )

    const result = await createCaller().withdraw.routeTokens({
      originAssetId: 'nep141:btc.omft.near',
    })

    expect(result.tokens.map((token) => token.id).sort()).toEqual([
      'nep141:btc.omft.near',
      'nep141:nbtc.bridge.near',
    ])
    expect(result.tokens.map((token) => token.blockchain).sort()).toEqual([
      'btc',
      'near',
    ])
    expect(result.tokens.every((token) => token.routeType === 'oneclick')).toBe(
      true,
    )
    expect(
      result.tokens.some((token) => token.blockchain === 'hyperliquid'),
    ).toBe(false)
  })

  it('routeTokens keeps same-symbol routing without injecting a near_direct route', async () => {
    getOneClickTokenListMock.mockResolvedValue([
      {
        assetId: 'nep141:xrp.omft.near',
        decimals: 6,
        blockchain: 'xrp',
        symbol: 'XRP',
        price: 2,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        assetId: 'nep141:xrp.bridge.near',
        decimals: 6,
        blockchain: 'near',
        symbol: 'XRP',
        price: 2,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
    ])
    getIntentTokenMetadataMock.mockResolvedValue(
      new Map([
        ['nep141:xrp.omft.near', { symbol: 'XRP', icon: '/xrp.svg' }],
        ['nep141:xrp.bridge.near', { symbol: 'XRP', icon: '/xrp-near.svg' }],
      ]),
    )

    const result = await createCaller().withdraw.routeTokens({
      originAssetId: 'nep141:xrp.omft.near',
    })

    expect(result.tokens.map((token) => token.blockchain).sort()).toEqual([
      'near',
      'xrp',
    ])
    expect(result.tokens.every((token) => token.routeType === 'oneclick')).toBe(
      true,
    )
    expect(
      result.tokens.some(
        (token) => (token.routeType as string | undefined) === 'near_direct',
      ),
    ).toBe(false)
  })

  it('preview builds a dry 1Click quote with the INTENTS withdraw request shape', async () => {
    mockTokenList()
    getIntentsBalanceMock.mockResolvedValue('5000000')
    oneClickQuoteMock.mockResolvedValue({
      correlationId: 'cid_preview_1',
      timestamp: '2026-01-01T00:00:00.000Z',
      signature: 'sig_preview_1',
      quote: {
        amountIn: '1500000',
        amountInFormatted: '1.5',
        amountInUsd: '1.5',
        amountOut: '1490000',
        amountOutFormatted: '1.49',
        amountOutUsd: '1.49',
        minAmountOut: '1400000',
        timeEstimate: 25,
      },
    })

    const result = await createCaller().withdraw.preview({
      intentsAccountId: 'alice.near',
      originAssetId: 'nep141:usdc.near',
      destinationAssetId:
        '1cs_v1:eth:erc20:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      amount: '1.5',
      recipient: '0x1111111111111111111111111111111111111111',
      slippageBps: 50,
    })

    expect(oneClickQuoteMock).toHaveBeenCalledWith(
      expect.objectContaining({
        dry: true,
        swapType: 'EXACT_INPUT',
        depositType: 'INTENTS',
        refundType: 'INTENTS',
        refundTo: 'alice.near',
        recipient: '0x1111111111111111111111111111111111111111',
        recipientType: 'DESTINATION_CHAIN',
      }),
    )
    expect(result.depositAddress).toBeUndefined()
    expect(result.quoteRequest.dry).toBe(true)
  })

  it('prepare builds a wet 1Click quote and returns a polling status key', async () => {
    mockTokenList()
    getIntentsBalanceMock.mockResolvedValue('5000000')
    oneClickQuoteMock.mockResolvedValue({
      correlationId: 'cid_prepare_1',
      timestamp: '2026-01-01T00:00:00.000Z',
      signature: 'sig_prepare_1',
      quote: {
        depositAddress: 'deposit.near',
        depositMemo: 'memo-1',
        amountIn: '1000000',
        amountInFormatted: '1',
        amountInUsd: '1',
        amountOut: '990000',
        amountOutFormatted: '0.99',
        amountOutUsd: '0.99',
        minAmountOut: '980000',
        timeEstimate: 25,
      },
    })

    const result = await createCaller().withdraw.prepare({
      intentsAccountId: 'alice.near',
      originAssetId: 'nep141:usdc.near',
      destinationAssetId:
        '1cs_v1:eth:erc20:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      amount: '1',
      recipient: '0x1111111111111111111111111111111111111111',
      slippageBps: 50,
      userAddress: 'alice.near',
      userChainType: 'near',
    })

    expect(oneClickQuoteMock).toHaveBeenCalledWith(
      expect.objectContaining({
        dry: false,
        swapType: 'EXACT_INPUT',
        depositType: 'INTENTS',
        refundType: 'INTENTS',
        recipientType: 'DESTINATION_CHAIN',
      }),
    )
    expect(result.preview.quoteRequest.dry).toBe(false)
    expect(result.statusKey).toEqual({
      depositAddress: 'deposit.near',
      depositMemo: 'memo-1',
    })
    expect(result.signingRequests).toHaveLength(1)
  })

  it('status proxies 1Click status using depositAddress and optional memo', async () => {
    oneClickStatusMock.mockResolvedValue({
      correlationId: 'cid_status_1',
      status: 'PROCESSING',
      updatedAt: '2026-01-01T00:05:00.000Z',
      swapDetails: {
        amountOutFormatted: '1.49',
      },
    })

    const result = await createCaller().withdraw.status({
      depositAddress: 'deposit.near',
      depositMemo: 'memo-1',
    })

    expect(oneClickStatusMock).toHaveBeenCalledWith({
      depositAddress: 'deposit.near',
      depositMemo: 'memo-1',
    })
    expect(result).toMatchObject({
      status: 'PROCESSING',
      updatedAt: '2026-01-01T00:05:00.000Z',
    })
  })
})
