import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { withdrawRouter } from './withdraw'

import { createTRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'

const {
  oneClickQuoteMock,
  oneClickStatusMock,
  oneClickTokensMock,
  getOneClickTokenListMock,
  getIntentsBalanceMock,
  getIntentTokenMetadataMock,
} = vi.hoisted(() => ({
  oneClickQuoteMock: vi.fn(),
  oneClickStatusMock: vi.fn(),
  oneClickTokensMock: vi.fn(),
  getOneClickTokenListMock: vi.fn(),
  getIntentsBalanceMock: vi.fn(),
  getIntentTokenMetadataMock: vi.fn(),
}))

vi.mock('@/server/integrations/oneclick', () => ({
  oneClickQuote: oneClickQuoteMock,
  oneClickStatus: oneClickStatusMock,
  oneClickSubmitDepositTx: vi.fn(),
  oneClickTokens: oneClickTokensMock,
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
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  oneClickQuoteMock.mockReset()
  oneClickStatusMock.mockReset()
  oneClickTokensMock.mockReset()
  getOneClickTokenListMock.mockReset()
  getIntentsBalanceMock.mockReset()
  getIntentTokenMetadataMock.mockReset()
})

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
  it('routeTokens returns symbol-matched network routes and hides unsupported chains', async () => {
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

    const trpc = createTRPCRouter({ withdraw: withdrawRouter })
    const caller = trpc.createCaller(makeTestContext())

    const result = await caller.withdraw.routeTokens({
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
    expect(
      result.tokens.some((token) => token.blockchain === 'hyperliquid'),
    ).toBe(false)
  })

  it('preview builds a withdraw quote for the selected recipient', async () => {
    mockTokenList()
    getIntentsBalanceMock.mockResolvedValue('5000000')
    oneClickQuoteMock.mockResolvedValue({
      correlationId: 'cid_1',
      timestamp: '2026-01-01T00:00:00.000Z',
      signature: 'sig_1',
      quote: {
        depositAddress: 'deposit.near',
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

    const trpc = createTRPCRouter({ withdraw: withdrawRouter })
    const caller = trpc.createCaller(makeTestContext())

    const result = await caller.withdraw.preview({
      intentsAccountId: 'alice.near',
      originAssetId: 'nep141:usdc.near',
      destinationAssetId:
        '1cs_v1:eth:erc20:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      amount: '1.5',
      recipient: '0x1111111111111111111111111111111111111111',
      slippageBps: 50,
    })

    expect(oneClickQuoteMock).toHaveBeenCalledTimes(1)
    expect(oneClickQuoteMock.mock.calls[0]?.[0]).toMatchObject({
      originAsset: 'nep141:usdc.near',
      destinationAsset:
        '1cs_v1:eth:erc20:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      amount: '1500000',
      depositType: 'INTENTS',
      refundType: 'INTENTS',
      refundTo: 'alice.near',
      recipient: '0x1111111111111111111111111111111111111111',
      recipientType: 'DESTINATION_CHAIN',
    })

    expect(result).toMatchObject({
      correlationId: 'cid_1',
      signature: 'sig_1',
      depositAddress: 'deposit.near',
      amountIn: '1500000',
      amountInFormatted: '1.5',
      amountOut: '1490000',
      amountOutFormatted: '1.49',
      minAmountOut: '1400000',
      originAssetId: 'nep141:usdc.near',
    })
  })

  it('prepare rejects requests that do not match the connected wallet owner', async () => {
    mockTokenList()

    const trpc = createTRPCRouter({ withdraw: withdrawRouter })
    const caller = trpc.createCaller(makeTestContext())

    await expect(
      caller.withdraw.prepare({
        intentsAccountId: 'alice.near',
        originAssetId: 'nep141:usdc.near',
        destinationAssetId:
          '1cs_v1:eth:erc20:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
        amount: '1',
        recipient: '0x1111111111111111111111111111111111111111',
        slippageBps: 50,
        userAddress: '0x1111111111111111111111111111111111111111',
        userChainType: 'evm',
      }),
    ).rejects.toThrow(
      'Connected wallet does not match the Intents account owner.',
    )

    expect(oneClickQuoteMock).not.toHaveBeenCalled()
  })

  it('prepare rejects insufficient intents balance before quoting', async () => {
    mockTokenList()
    getIntentsBalanceMock.mockResolvedValue('250000')

    const trpc = createTRPCRouter({ withdraw: withdrawRouter })
    const caller = trpc.createCaller(makeTestContext())

    await expect(
      caller.withdraw.prepare({
        intentsAccountId: 'alice.near',
        originAssetId: 'nep141:usdc.near',
        destinationAssetId:
          '1cs_v1:eth:erc20:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
        amount: '1',
        recipient: '0x1111111111111111111111111111111111111111',
        slippageBps: 50,
        userAddress: 'alice.near',
        userChainType: 'near',
      }),
    ).rejects.toThrow('Insufficient USDC balance in Intents.')

    expect(oneClickQuoteMock).not.toHaveBeenCalled()
  })

  it('status proxies 1Click status by deposit address and memo', async () => {
    oneClickStatusMock.mockResolvedValue({
      correlationId: 'cid_2',
      status: 'PROCESSING',
      updatedAt: '2026-01-01T00:05:00.000Z',
      swapDetails: {
        amountOutFormatted: '1.49',
      },
    })

    const trpc = createTRPCRouter({ withdraw: withdrawRouter })
    const caller = trpc.createCaller(makeTestContext())

    const result = await caller.withdraw.status({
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
