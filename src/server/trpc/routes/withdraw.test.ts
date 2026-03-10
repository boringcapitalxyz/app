import { authIdentity, messageFactory } from '@defuse-protocol/internal-utils'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { withdrawRouter } from './withdraw'

import { NearDirectWithdrawalError } from '@/server/integrations/withdrawDirectErrors'
import { createTRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'

const {
  oneClickQuoteMock,
  oneClickStatusMock,
  oneClickTokensMock,
  getOneClickTokenListMock,
  getIntentsBalanceMock,
  getIntentTokenMetadataMock,
  buildNearDirectWithdrawalIntentsMock,
} = vi.hoisted(() => ({
  oneClickQuoteMock: vi.fn(),
  oneClickStatusMock: vi.fn(),
  oneClickTokensMock: vi.fn(),
  getOneClickTokenListMock: vi.fn(),
  getIntentsBalanceMock: vi.fn(),
  getIntentTokenMetadataMock: vi.fn(),
  buildNearDirectWithdrawalIntentsMock: vi.fn(),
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

vi.mock('@/server/services/withdrawDirect', () => ({
  buildNearDirectWithdrawalIntents: buildNearDirectWithdrawalIntentsMock,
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
  buildNearDirectWithdrawalIntentsMock.mockReset()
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

function mockNearDirectTokenList() {
  getOneClickTokenListMock.mockResolvedValue([
    {
      assetId: 'nep141:xrp.omft.near',
      decimals: 6,
      blockchain: 'xrp',
      symbol: 'XRP',
      price: 2,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
    },
  ])
}

function mockNearDirectCrossAssetTokenList() {
  getOneClickTokenListMock.mockResolvedValue([
    {
      assetId: 'solana:5cM5GGHdChkRBRTYUKKkFwVHLFD9LtRmedksYFVth4yM',
      decimals: 6,
      blockchain: 'sol',
      symbol: 'XRP',
      price: 2,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      assetId: 'nep141:xrp.omft.near',
      decimals: 6,
      blockchain: 'xrp',
      symbol: 'XRP',
      price: 2,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
    },
  ])
}

function buildTransferIntent() {
  const intent = messageFactory.makeInnerTransferMessage({
    tokenDeltas: [['nep141:xrp.omft.near', 100n]],
    signerId: authIdentity.authHandleToIntentsUserId('alice.near', 'near'),
    deadlineTimestamp: Date.parse('2026-01-01T00:00:00.000Z'),
    receiverId: 'bridge.near',
  }).intents?.[0]
  if (!intent || intent.intent !== 'transfer') {
    throw new Error('Failed to build transfer intent for test')
  }
  return intent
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

  it('routeTokens matches wrapped NEAR aliases and returns NEAR display symbols', async () => {
    const nearOmniAlias =
      'nep245:v2_1.omni.hot.tg:56_SZzgw3HSudhZcTwPWUTi2RJB19t'

    getOneClickTokenListMock.mockResolvedValue([
      {
        assetId: 'nep141:wrap.near',
        decimals: 24,
        blockchain: 'near',
        symbol: 'wNEAR',
        price: 7,
        priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        assetId: nearOmniAlias,
        decimals: 24,
        blockchain: 'near',
        symbol: 'NEAR',
        price: 7,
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
        ['nep141:wrap.near', { symbol: 'wNEAR', icon: '/near-wrap.svg' }],
        [nearOmniAlias, { symbol: 'NEAR', icon: '/near-omni.svg' }],
      ]),
    )

    const trpc = createTRPCRouter({ withdraw: withdrawRouter })
    const caller = trpc.createCaller(makeTestContext())

    const result = await caller.withdraw.routeTokens({
      originAssetId: 'nep141:wrap.near',
    })

    expect(result.tokens.map((token) => token.id).sort()).toEqual([
      'nep141:wrap.near',
      nearOmniAlias,
    ])
    expect(result.tokens.map((token) => token.symbol)).toEqual(['NEAR', 'NEAR'])
  })

  it('routeTokens includes oneclick and near-direct chain routes for XRP', async () => {
    mockNearDirectTokenList()
    getIntentTokenMetadataMock.mockResolvedValue(
      new Map([['nep141:xrp.omft.near', { symbol: 'XRP', icon: '/xrp.svg' }]]),
    )

    const trpc = createTRPCRouter({ withdraw: withdrawRouter })
    const caller = trpc.createCaller(makeTestContext())

    const result = await caller.withdraw.routeTokens({
      originAssetId: 'nep141:xrp.omft.near',
    })

    expect(result.tokens).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'nep141:xrp.omft.near',
          blockchain: 'xrp',
          routeType: 'oneclick',
        }),
        expect.objectContaining({
          id: 'nep141:xrp.omft.near',
          blockchain: 'near',
          routeType: 'near_direct',
        }),
      ]),
    )
  })

  it('routeTokens does not include near-direct route for non-matching XRP origin asset', async () => {
    mockNearDirectCrossAssetTokenList()
    getIntentTokenMetadataMock.mockResolvedValue(
      new Map([
        ['nep141:xrp.omft.near', { symbol: 'XRP', icon: '/xrp.svg' }],
        [
          'solana:5cM5GGHdChkRBRTYUKKkFwVHLFD9LtRmedksYFVth4yM',
          { symbol: 'XRP', icon: '/xrp-sol.svg' },
        ],
      ]),
    )

    const trpc = createTRPCRouter({ withdraw: withdrawRouter })
    const caller = trpc.createCaller(makeTestContext())

    const result = await caller.withdraw.routeTokens({
      originAssetId: 'solana:5cM5GGHdChkRBRTYUKKkFwVHLFD9LtRmedksYFVth4yM',
    })

    expect(
      result.tokens.some(
        (token) =>
          token.id === 'nep141:xrp.omft.near' &&
          token.blockchain === 'near' &&
          token.routeType === 'near_direct',
      ),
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
    ).rejects.toMatchObject({
      cause: {
        appError: {
          machine: {
            domain: 'WALLET',
            reason: 'CONNECTED_ACCOUNT_MISMATCH',
          },
        },
      },
    })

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
    ).rejects.toMatchObject({
      cause: {
        appError: {
          machine: {
            domain: 'WITHDRAW',
            reason: 'INTENTS_BALANCE_INSUFFICIENT',
          },
          debug: {
            entityId: 'nep141:usdc.near',
          },
        },
      },
    })

    expect(oneClickQuoteMock).not.toHaveBeenCalled()
  })

  it('preview uses near-direct mode when destination chain is near for enabled asset', async () => {
    mockNearDirectTokenList()
    getIntentsBalanceMock.mockResolvedValue('5000000')
    buildNearDirectWithdrawalIntentsMock.mockResolvedValue({
      withdrawalParams: {
        assetId: 'nep141:xrp.omft.near',
        amount: 1_500_000n,
        destinationAddress: 'alice.near',
        feeInclusive: true,
        routeConfig: { route: 'near_withdrawal' },
      },
      feeEstimation: {
        amount: 1_000n,
      },
      feeAmountBase: 1_000n,
      amountOutBase: 1_499_000n,
      intents: [buildTransferIntent()],
    })

    const trpc = createTRPCRouter({ withdraw: withdrawRouter })
    const caller = trpc.createCaller(makeTestContext())

    const result = await caller.withdraw.preview({
      intentsAccountId: 'alice.near',
      originAssetId: 'nep141:xrp.omft.near',
      destinationAssetId: 'nep141:xrp.omft.near',
      destinationChain: 'near',
      amount: '1.5',
      recipient: 'alice.near',
      slippageBps: 50,
    })

    expect(oneClickQuoteMock).not.toHaveBeenCalled()
    expect(result.executionMode).toBe('NEAR_DIRECT')
    expect(result.destinationChain).toBe('near')
    expect(result.feeAmount).toBe('1000')
  })

  it('preview preserves typed near-direct recipient errors', async () => {
    mockNearDirectTokenList()
    getIntentsBalanceMock.mockResolvedValue('5000000')
    buildNearDirectWithdrawalIntentsMock.mockRejectedValue(
      new NearDirectWithdrawalError({
        kind: 'INVALID_RECIPIENT',
        message: 'Invalid destination.',
        providerName: 'InvalidDestinationAddressForWithdrawalError',
      }),
    )

    const trpc = createTRPCRouter({ withdraw: withdrawRouter })
    const caller = trpc.createCaller(makeTestContext())

    await expect(
      caller.withdraw.preview({
        intentsAccountId: 'alice.near',
        originAssetId: 'nep141:xrp.omft.near',
        destinationAssetId: 'nep141:xrp.omft.near',
        destinationChain: 'near',
        amount: '1.5',
        recipient: 'not-a-near-account',
        slippageBps: 50,
      }),
    ).rejects.toMatchObject({
      cause: {
        appError: {
          machine: {
            domain: 'WITHDRAW',
            reason: 'RECIPIENT_INVALID',
          },
        },
      },
    })
  })

  it('prepare returns a null status key for near-direct mode', async () => {
    mockNearDirectTokenList()
    getIntentsBalanceMock.mockResolvedValue('5000000')
    buildNearDirectWithdrawalIntentsMock.mockResolvedValue({
      withdrawalParams: {
        assetId: 'nep141:xrp.omft.near',
        amount: 1_000_000n,
        destinationAddress: 'alice.near',
        feeInclusive: true,
        routeConfig: { route: 'near_withdrawal' },
      },
      feeEstimation: {
        amount: 1_000n,
      },
      feeAmountBase: 1_000n,
      amountOutBase: 999_000n,
      intents: [buildTransferIntent()],
    })

    const trpc = createTRPCRouter({ withdraw: withdrawRouter })
    const caller = trpc.createCaller(makeTestContext())

    const result = await caller.withdraw.prepare({
      intentsAccountId: 'alice.near',
      originAssetId: 'nep141:xrp.omft.near',
      destinationAssetId: 'nep141:xrp.omft.near',
      destinationChain: 'near',
      amount: '1',
      recipient: 'alice.near',
      slippageBps: 50,
      userAddress: 'alice.near',
      userChainType: 'near',
    })

    expect(oneClickQuoteMock).not.toHaveBeenCalled()
    expect(result.preview.executionMode).toBe('NEAR_DIRECT')
    expect(result.statusKey).toBeNull()
    expect(result.signingRequests).toHaveLength(1)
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
